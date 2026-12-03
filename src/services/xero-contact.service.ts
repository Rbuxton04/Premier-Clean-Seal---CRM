import { createHash } from "crypto";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import {
  matchXeroContact, buildNewXeroContact, toCandidate,
  type XeroContactCandidate, type ContactMatch, type AddressForContact,
} from "@/lib/xero/contact-match";
import { xeroRequest, XeroApiError } from "@/services/xero-api.service";

// Phase 2B, section 3 -- linking customers to Xero contacts. Service
// functions return what happened (auto-linked / created) so the calling
// action can write the audit entry, per the project's action-layer audit
// convention.

export type CustomerXeroContact = { customerId: string; xeroContactId: string | null; xeroContactName: string | null };

export type ContactLinkEvent = { kind: "auto-linked" | "linked" | "created"; contactId: string; contactName: string; matchedOn?: "email" | "name" };

export type EnsureContactResult =
  | { ok: true; contactId: string; event: ContactLinkEvent | null }
  | { ok: false; needsChoice: true; candidates: XeroContactCandidate[]; reason: string };

type ContactsResponse = { Contacts?: Array<Record<string, unknown>> };

async function loadCustomer(customerId: string) {
  return db.customer.findFirstOrThrow({
    where: { id: customerId, organisationId: ORG_ID },
    select: {
      id: true, name: true, company: true, email: true, phone: true, xeroContactId: true, xeroContactName: true,
      properties: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, take: 1, select: { addressLine1: true, addressLine2: true, city: true, postcode: true } },
    },
  });
}

async function searchContacts(term: string): Promise<XeroContactCandidate[]> {
  const trimmed = term.trim();
  if (trimmed.length < 2) return [];
  const res = await xeroRequest<ContactsResponse>("/Contacts", { query: { searchTerm: trimmed, page: 1, pageSize: 25 } });
  return (res.Contacts ?? []).map(toCandidate).filter((c): c is XeroContactCandidate => c !== null);
}

/** Runs the email-then-name search and applies the matching rules. 1-3 light GETs. */
export async function findXeroContactMatch(customerId: string): Promise<ContactMatch> {
  const customer = await loadCustomer(customerId);
  const emailResults = customer.email ? await searchContacts(customer.email) : [];
  const nameTerms = Array.from(new Set([customer.company, customer.name].filter((t): t is string => Boolean(t?.trim()))));
  const nameResults: XeroContactCandidate[] = [];
  // Skip the name searches when the email search already settled it.
  const early = matchXeroContact(customer, emailResults, []);
  if (early.kind !== "exact") {
    for (const term of nameTerms) nameResults.push(...(await searchContacts(term)));
  }
  return early.kind === "exact" ? early : matchXeroContact(customer, emailResults, nameResults);
}

/** Free-text search for the "Change" / picker box. */
export async function searchXeroContacts(term: string): Promise<XeroContactCandidate[]> {
  return (await searchContacts(term)).filter((c) => c.status !== "ARCHIVED");
}

export async function linkCustomerToXeroContact(customerId: string, contactId: string): Promise<ContactLinkEvent> {
  // Re-read the contact from Xero: confirms it exists in THIS organisation
  // and gives us its current name.
  const res = await xeroRequest<ContactsResponse>(`/Contacts/${encodeURIComponent(contactId)}`);
  const contact = (res.Contacts ?? []).map(toCandidate).find((c) => c?.contactId === contactId);
  if (!contact) throw new Error("That contact wasn't found in Xero.");
  if (contact.status === "ARCHIVED") throw new Error("That Xero contact is archived -- restore it in Xero first, or pick another.");
  await db.customer.update({ where: { id: customerId }, data: { xeroContactId: contact.contactId, xeroContactName: contact.name } });
  return { kind: "linked", contactId: contact.contactId, contactName: contact.name };
}

/**
 * "Create new in Xero". Re-runs the search first and refuses if an exact
 * match has appeared since (e.g. someone added it in Xero meanwhile) --
 * belt and braces against duplicates. The Idempotency-Key makes a
 * double-click or a retried request return the same contact, not two.
 */
export async function createXeroContactForCustomer(customerId: string, options: { billing?: AddressForContact | null; force?: boolean } = {}): Promise<ContactLinkEvent> {
  const customer = await loadCustomer(customerId);
  if (customer.xeroContactId) throw new Error("This customer is already linked to a Xero contact -- unlink it first.");
  if (!options.force) {
    const match = await findXeroContactMatch(customerId);
    if (match.kind === "exact") {
      throw new Error(`Xero already has a matching contact (${match.contact.name}) -- link that one instead.`);
    }
  }

  const billing = options.billing ?? customer.properties[0] ?? null;
  const body = buildNewXeroContact(customer, billing);
  const key = createHash("sha256").update(`${customerId}:${JSON.stringify(body)}`).digest("hex").slice(0, 40);
  let res: ContactsResponse;
  try {
    res = await xeroRequest<ContactsResponse>("/Contacts", { method: "PUT", body: { Contacts: [body] }, idempotencyKey: `pcs-contact-${key}` });
  } catch (err) {
    if (err instanceof XeroApiError && /already assigned to another contact/i.test(err.message)) {
      throw new Error(`Xero already has a contact called "${String(body.Name)}" -- use Change to link it instead.`);
    }
    throw err;
  }
  const created = (res.Contacts ?? []).map(toCandidate).find((c) => c !== null);
  if (!created) throw new Error("Xero didn't return the new contact.");
  await db.customer.update({ where: { id: customerId }, data: { xeroContactId: created.contactId, xeroContactName: created.name } });
  return { kind: "created", contactId: created.contactId, contactName: created.name };
}

export async function unlinkCustomerXeroContact(customerId: string): Promise<{ previous: CustomerXeroContact }> {
  const customer = await loadCustomer(customerId);
  await db.customer.update({ where: { id: customerId }, data: { xeroContactId: null, xeroContactName: null } });
  return { previous: { customerId, xeroContactId: customer.xeroContactId, xeroContactName: customer.xeroContactName } };
}

/**
 * Before an invoice is first pushed: the customer's linked contact, or a
 * single exact match (auto-linked), or -- when Xero has nothing similar at
 * all -- a new contact (billing address from the job's property, else the
 * customer's first property). Anything ambiguous comes back as
 * needsChoice; the push stops and the user picks.
 */
export async function ensureXeroContactForCustomer(customerId: string, billing: AddressForContact | null): Promise<EnsureContactResult> {
  const customer = await loadCustomer(customerId);
  if (customer.xeroContactId) return { ok: true, contactId: customer.xeroContactId, event: null };

  const match = await findXeroContactMatch(customerId);
  if (match.kind === "exact") {
    await db.customer.update({ where: { id: customerId }, data: { xeroContactId: match.contact.contactId, xeroContactName: match.contact.name } });
    return { ok: true, contactId: match.contact.contactId, event: { kind: "auto-linked", contactId: match.contact.contactId, contactName: match.contact.name, matchedOn: match.matchedOn } };
  }
  if (match.kind === "choose") return { ok: false, needsChoice: true, candidates: match.candidates, reason: match.reason };

  const created = await createXeroContactForCustomer(customerId, { billing, force: true });
  return { ok: true, contactId: created.contactId, event: created };
}

export async function getCustomerXeroContact(customerId: string): Promise<CustomerXeroContact> {
  const c = await db.customer.findFirstOrThrow({ where: { id: customerId, organisationId: ORG_ID }, select: { id: true, xeroContactId: true, xeroContactName: true } });
  return { customerId: c.id, xeroContactId: c.xeroContactId, xeroContactName: c.xeroContactName };
}
