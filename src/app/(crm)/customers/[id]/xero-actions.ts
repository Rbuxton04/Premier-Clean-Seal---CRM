"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission, ForbiddenError } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import * as XeroContacts from "@/services/xero-contact.service";
import { describeXeroError } from "@/services/xero-api.service";
import type { XeroContactCandidate } from "@/lib/xero/contact-match";

// Phase 2B, section 3 -- link a customer to its Xero contact. Also used
// by the invoice page's picker when a push stops for a contact choice.
// Admin/Office (the "invoices: update" permission) -- this decides who
// invoices are addressed to in the company's accounts.

export type XeroContactLookup =
  | { ok: true; suggested: XeroContactCandidate | null; candidates: XeroContactCandidate[]; reason: string | null }
  | { ok: false; message: string };

const idSchema = z.string().min(1).max(100);

function revalidateCustomer(customerId: string) {
  revalidatePath(`/customers/${customerId}`);
}

export async function findXeroContactMatchAction(customerId: string): Promise<XeroContactLookup> {
  try {
    await requirePermission("invoices", "update");
    const match = await XeroContacts.findXeroContactMatch(idSchema.parse(customerId));
    if (match.kind === "exact") return { ok: true, suggested: match.contact, candidates: [match.contact], reason: `Exact ${match.matchedOn} match in Xero.` };
    if (match.kind === "choose") return { ok: true, suggested: null, candidates: match.candidates, reason: match.reason };
    return { ok: true, suggested: null, candidates: [], reason: "No similar contact in Xero." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    return { ok: false, message: describeXeroError(err) };
  }
}

export async function searchXeroContactsAction(term: string): Promise<XeroContactLookup> {
  try {
    await requirePermission("invoices", "update");
    const parsed = z.string().trim().min(2, "Type at least 2 characters.").max(200).safeParse(term);
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Type a name or email." };
    const candidates = await XeroContacts.searchXeroContacts(parsed.data);
    return { ok: true, suggested: null, candidates, reason: candidates.length === 0 ? "Nothing found." : null };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    return { ok: false, message: describeXeroError(err) };
  }
}

export type XeroContactActionResult = { ok: boolean; message: string };

export async function linkXeroContactAction(customerId: string, contactId: string): Promise<XeroContactActionResult> {
  try {
    await requirePermission("invoices", "update");
    const before = await XeroContacts.getCustomerXeroContact(idSchema.parse(customerId));
    const event = await XeroContacts.linkCustomerToXeroContact(customerId, idSchema.parse(contactId));
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "UPDATE", resource: "customer.xeroContact", resourceId: customerId, before, after: { xeroContactId: event.contactId, xeroContactName: event.contactName, how: "picked" }, ip });
    revalidateCustomer(customerId);
    return { ok: true, message: `Linked to ${event.contactName} in Xero` };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    return { ok: false, message: describeXeroError(err) };
  }
}

export async function createXeroContactAction(customerId: string): Promise<XeroContactActionResult> {
  try {
    await requirePermission("invoices", "update");
    const event = await XeroContacts.createXeroContactForCustomer(idSchema.parse(customerId));
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "CREATE", resource: "customer.xeroContact", resourceId: customerId, after: { xeroContactId: event.contactId, xeroContactName: event.contactName, how: "created" }, ip });
    revalidateCustomer(customerId);
    return { ok: true, message: `Created ${event.contactName} in Xero` };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    return { ok: false, message: describeXeroError(err) };
  }
}

export async function unlinkXeroContactAction(customerId: string): Promise<XeroContactActionResult> {
  try {
    await requirePermission("invoices", "update");
    const { previous } = await XeroContacts.unlinkCustomerXeroContact(idSchema.parse(customerId));
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "UPDATE", resource: "customer.xeroContact", resourceId: customerId, before: previous, after: { xeroContactId: null }, ip });
    revalidateCustomer(customerId);
    return { ok: true, message: "Unlinked from Xero" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    return { ok: false, message: describeXeroError(err) };
  }
}
