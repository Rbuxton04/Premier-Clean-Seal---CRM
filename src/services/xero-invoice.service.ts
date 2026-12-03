import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { formatGBP } from "@/lib/utils";
import {
  buildXeroInvoiceBody, invoiceContentHash, expectedLineTotal,
  XERO_EDITABLE_STATUSES, XERO_LOCKED_STATUSES,
  type PayloadInvoice, type PayloadMapping, type XeroInvoiceBody,
} from "@/lib/xero/invoice-payload";
import { planInvoiceLinks, type InvoiceLinkPlan, type XeroInvoiceForLink } from "@/lib/xero/existing-invoice-match";
import type { XeroContactCandidate } from "@/lib/xero/contact-match";
import { xeroRequest, describeXeroError } from "@/services/xero-api.service";
import { getActiveXeroConnection, isXeroLinked } from "@/services/xero-connection.service";
import { getXeroSettings, type XeroSettingsView } from "@/services/xero-settings.service";
import { ensureXeroContactForCustomer, type ContactLinkEvent } from "@/services/xero-contact.service";

// Phase 2B, section 4 -- pushing CRM invoices to Xero. Every create is
// idempotent three ways: an invoice already linked is updated (or left
// alone), never re-created; before a first create Xero is searched for the
// same invoice number; and the create carries an Idempotency-Key derived
// from the invoice and its content, so a double click, a retry, or the
// auto-push racing the button all land on the same Xero invoice. The
// unique index on Invoice.xeroInvoiceId is the last line of defence.

export type XeroPushOutcome =
  | { ok: true; action: "created" | "updated" | "linked-existing" | "unchanged"; invoiceNumber: string; xeroInvoiceId: string; xeroStatus: string; contactEvent: ContactLinkEvent | null; warning: string | null }
  | { ok: false; reason: "needs-contact"; invoiceNumber: string; customerId: string; message: string; candidates: XeroContactCandidate[] }
  | { ok: false; reason: "locked-in-xero"; invoiceNumber: string; xeroInvoiceId: string; message: string }
  | { ok: false; reason: "not-ready" | "error"; invoiceNumber: string; message: string };

export const CHANGED_AFTER_APPROVAL_MESSAGE =
  "Changed in the CRM after it was approved in Xero -- update it in Xero or void and re-send.";

type XeroInvoiceRaw = Record<string, unknown>;
type InvoicesResponse = { Invoices?: XeroInvoiceRaw[] };

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0));

async function loadForPush(invoiceId: string) {
  return db.invoice.findFirst({
    where: { id: invoiceId, customer: { organisationId: ORG_ID } },
    select: {
      id: true, invoiceNumber: true, poNumber: true, createdAt: true, dueDate: true, amount: true, subtotal: true,
      vatApplied: true, reverseCharge: true, deletedAt: true, customerId: true, jobId: true,
      xeroInvoiceId: true, xeroStatus: true, xeroPushedHash: true,
      lineItems: { orderBy: { sortOrder: "asc" }, select: { description: true, quantity: true, unitPrice: true, total: true, kind: true, cisCategory: true } },
      customer: {
        select: {
          id: true, xeroContactId: true,
          properties: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, take: 1, select: { addressLine1: true, addressLine2: true, city: true, postcode: true } },
        },
      },
      job: { select: { property: { select: { addressLine1: true, addressLine2: true, city: true, postcode: true } } } },
    },
  });
}
type LoadedInvoice = NonNullable<Awaited<ReturnType<typeof loadForPush>>>;

function toPayloadInvoice(inv: LoadedInvoice, contactId: string): PayloadInvoice {
  return {
    invoiceNumber: inv.invoiceNumber,
    poNumber: inv.poNumber,
    issuedAt: inv.createdAt,
    dueDate: inv.dueDate,
    contactId,
    vatApplied: inv.vatApplied,
    reverseCharge: inv.reverseCharge,
    lines: inv.lineItems.map((l) => ({
      description: l.description,
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
      total: Number(l.total),
      kind: l.kind,
      cisCategory: l.cisCategory,
    })),
  };
}

function toMapping(s: XeroSettingsView): PayloadMapping {
  return {
    labourAccountCode: s.labourAccountCode,
    materialsAccountCode: s.materialsAccountCode,
    noVatTaxType: s.noVatTaxType,
    vatTaxType: s.vatTaxType,
    reverseChargeTaxType: s.reverseChargeTaxType,
    sendStatus: s.sendStatus,
    brandingThemeId: s.brandingThemeId,
  };
}

async function getXeroInvoice(xeroInvoiceId: string): Promise<XeroInvoiceRaw | null> {
  const res = await xeroRequest<InvoicesResponse>(`/Invoices/${encodeURIComponent(xeroInvoiceId)}`);
  return res.Invoices?.[0] ?? null;
}

/** Live (not deleted/voided) Xero sales invoices with this exact number, any contact. */
async function findLiveXeroInvoicesByNumber(invoiceNumber: string): Promise<XeroInvoiceRaw[]> {
  const res = await xeroRequest<InvoicesResponse>("/Invoices", {
    query: { InvoiceNumbers: invoiceNumber, Statuses: "DRAFT,SUBMITTED,AUTHORISED,PAID", page: 1 },
  });
  return (res.Invoices ?? []).filter((x) => str(x.Type) === "ACCREC" && str(x.InvoiceNumber).trim().toUpperCase() === invoiceNumber.trim().toUpperCase());
}

/** Xero computes tax per line and may round differently from the CRM's VAT-on-subtotal -- flag any difference rather than hide it. */
function totalWarning(inv: LoadedInvoice, xero: XeroInvoiceRaw): string | null {
  const xeroTotal = num(xero.Total);
  const crmTotal = Number(inv.amount);
  if (!Number.isFinite(xeroTotal) || Math.abs(xeroTotal - crmTotal) < 0.005) return null;
  return `Xero's total (${formatGBP(xeroTotal)}) differs from the CRM's (${formatGBP(crmTotal)}) -- check the VAT/tax rate on the Xero copy.`;
}

async function saveLink(invoiceId: string, data: { xeroInvoiceId: string; xeroStatus: string; xeroPushedHash: string | null; xeroSyncError: string | null }): Promise<void> {
  try {
    await db.invoice.update({ where: { id: invoiceId }, data: { ...data, xeroSyncedAt: new Date() } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new Error("That Xero invoice is already linked to a different CRM invoice.");
    }
    throw err;
  }
}

async function recordPushError(invoiceId: string, message: string): Promise<void> {
  await db.invoice.update({ where: { id: invoiceId }, data: { xeroSyncError: message } });
}

async function timeline(inv: { customerId: string; jobId: string | null; id: string }, title: string): Promise<void> {
  await db.timelineEvent.create({ data: { customerId: inv.customerId, jobId: inv.jobId, invoiceId: inv.id, type: "INVOICE_XERO", title } });
}

async function updateDraft(inv: LoadedInvoice, xeroInvoiceId: string, body: XeroInvoiceBody, hash: string, contactEvent: ContactLinkEvent | null, action: "updated" | "linked-existing"): Promise<XeroPushOutcome> {
  // Approval happens in Xero: an update never promotes a draft, whatever
  // the "send as" setting says.
  const res = await xeroRequest<InvoicesResponse>(`/Invoices/${encodeURIComponent(xeroInvoiceId)}`, {
    method: "POST",
    body: { Invoices: [{ ...body, InvoiceID: xeroInvoiceId, Status: "DRAFT" }] },
  });
  const updated = res.Invoices?.[0] ?? {};
  const status = str(updated.Status) || "DRAFT";
  const warning = totalWarning(inv, updated);
  await saveLink(inv.id, { xeroInvoiceId, xeroStatus: status, xeroPushedHash: hash, xeroSyncError: warning });
  await timeline(inv, action === "updated" ? `Xero draft of ${inv.invoiceNumber} updated` : `Invoice ${inv.invoiceNumber} linked to its existing Xero copy`);
  return { ok: true, action, invoiceNumber: inv.invoiceNumber, xeroInvoiceId, xeroStatus: status, contactEvent, warning };
}

/**
 * Send (or re-send) one invoice to Xero. Safe to call repeatedly: an
 * unchanged invoice is a no-op, a changed Draft is updated in place, a
 * changed Approved/Paid one is left untouched with a warning.
 */
export async function pushInvoiceToXero(invoiceId: string): Promise<XeroPushOutcome> {
  const inv = await loadForPush(invoiceId);
  if (!inv) return { ok: false, reason: "error", invoiceNumber: "?", message: "Invoice not found." };
  const n = inv.invoiceNumber;
  if (inv.deletedAt) return { ok: false, reason: "not-ready", invoiceNumber: n, message: "This invoice is voided in the CRM." };

  const connection = await getActiveXeroConnection();
  if (!connection) return { ok: false, reason: "not-ready", invoiceNumber: n, message: "Xero isn't connected." };
  const settings = await getXeroSettings();
  if (!settings.saved) return { ok: false, reason: "not-ready", invoiceNumber: n, message: "Save the Xero mapping in Settings -> Integrations before sending invoices." };
  const mapping = toMapping(settings);

  try {
    // --- Already linked: update a Draft, warn on Approved/Paid, never re-create.
    if (inv.xeroInvoiceId) {
      const xero = await getXeroInvoice(inv.xeroInvoiceId);
      const status = str(xero?.Status);
      if (!xero || status === "DELETED") {
        // Its Draft was deleted (by us on a CRM void, or in Xero): the
        // number is free again, so fall through and send it fresh.
        await db.invoice.update({ where: { id: inv.id }, data: { xeroInvoiceId: null, xeroStatus: null, xeroPushedHash: null } });
        inv.xeroInvoiceId = null;
      } else if (status === "VOIDED") {
        const message = "This invoice was voided in Xero. If it should go to Xero again, an admin can unlink it here and send it as new.";
        await db.invoice.update({ where: { id: inv.id }, data: { xeroStatus: status, xeroSyncedAt: new Date(), xeroSyncError: message } });
        return { ok: false, reason: "error", invoiceNumber: n, message };
      } else {
        const contactId = str((xero.Contact as Record<string, unknown> | undefined)?.ContactID) || inv.customer.xeroContactId || "";
        const built = buildXeroInvoiceBody(toPayloadInvoice(inv, contactId), mapping);
        if (!built.ok) {
          await recordPushError(inv.id, built.problems.join(" "));
          return { ok: false, reason: "not-ready", invoiceNumber: n, message: built.problems.join(" ") };
        }
        const unchanged = inv.xeroPushedHash === built.hash;
        if (XERO_EDITABLE_STATUSES.has(status) && !unchanged) {
          return await updateDraft(inv, inv.xeroInvoiceId, built.body, built.hash, null, "updated");
        }
        if (XERO_LOCKED_STATUSES.has(status) && !unchanged && inv.xeroPushedHash !== null) {
          await db.invoice.update({ where: { id: inv.id }, data: { xeroStatus: status, xeroSyncedAt: new Date() } });
          return { ok: false, reason: "locked-in-xero", invoiceNumber: n, xeroInvoiceId: inv.xeroInvoiceId, message: CHANGED_AFTER_APPROVAL_MESSAGE };
        }
        await db.invoice.update({ where: { id: inv.id }, data: { xeroStatus: status, xeroSyncedAt: new Date(), xeroSyncError: null } });
        return { ok: true, action: "unchanged", invoiceNumber: n, xeroInvoiceId: inv.xeroInvoiceId, xeroStatus: status, contactEvent: null, warning: null };
      }
    }

    // --- First push: the contact, then a duplicate check, then create.
    const billing = inv.job?.property ?? inv.customer.properties[0] ?? null;
    const contact = await ensureXeroContactForCustomer(inv.customerId, billing);
    if (!contact.ok) {
      const message = `Choose which Xero contact ${n} goes to -- ${contact.reason}`;
      await recordPushError(inv.id, message);
      return { ok: false, reason: "needs-contact", invoiceNumber: n, customerId: inv.customerId, message, candidates: contact.candidates };
    }

    const built = buildXeroInvoiceBody(toPayloadInvoice(inv, contact.contactId), mapping);
    if (!built.ok) {
      await recordPushError(inv.id, built.problems.join(" "));
      return { ok: false, reason: "not-ready", invoiceNumber: n, message: built.problems.join(" ") };
    }

    const existing = await findLiveXeroInvoicesByNumber(n);
    const forContact = existing.filter((x) => str((x.Contact as Record<string, unknown> | undefined)?.ContactID) === contact.contactId);
    if (forContact.length === 1) {
      const x = forContact[0];
      const xId = str(x.InvoiceID);
      const status = str(x.Status);
      if (XERO_EDITABLE_STATUSES.has(status)) return await updateDraft(inv, xId, built.body, built.hash, contact.event, "linked-existing");
      // Approved/paid already: link it as-is; we don't know exactly what's
      // in it, so no "changed" fingerprint (null = don't warn).
      await saveLink(inv.id, { xeroInvoiceId: xId, xeroStatus: status, xeroPushedHash: null, xeroSyncError: totalWarning(inv, x) });
      await timeline(inv, `Invoice ${n} linked to its existing Xero copy (${status.toLowerCase()})`);
      return { ok: true, action: "linked-existing", invoiceNumber: n, xeroInvoiceId: xId, xeroStatus: status, contactEvent: contact.event, warning: null };
    }
    if (existing.length > 0) {
      const other = existing[0];
      const who = str((other.Contact as Record<string, unknown> | undefined)?.Name) || "another contact";
      const message = `Xero already has an invoice numbered ${n} (for ${who}). Not sent, to avoid a duplicate -- check Xero, or use Link existing Xero invoices.`;
      await recordPushError(inv.id, message);
      return { ok: false, reason: "error", invoiceNumber: n, message };
    }

    const res = await xeroRequest<InvoicesResponse>("/Invoices", {
      method: "PUT",
      body: { Invoices: [built.body] },
      idempotencyKey: `pcs-invoice-${inv.id}-${built.hash.slice(0, 24)}`,
    });
    const created = res.Invoices?.[0];
    const xId = str(created?.InvoiceID);
    if (!created || !xId) throw new Error("Xero didn't return the new invoice.");
    const status = str(created.Status) || built.body.Status;
    const warning = totalWarning(inv, created);
    await saveLink(inv.id, { xeroInvoiceId: xId, xeroStatus: status, xeroPushedHash: built.hash, xeroSyncError: warning });
    await timeline(inv, `Invoice ${n} sent to Xero (${status === "DRAFT" ? "draft" : "approved"})`);
    return { ok: true, action: "created", invoiceNumber: n, xeroInvoiceId: xId, xeroStatus: status, contactEvent: contact.event, warning };
  } catch (err) {
    const message = describeXeroError(err);
    await recordPushError(inv.id, message).catch(() => undefined);
    return { ok: false, reason: "error", invoiceNumber: n, message };
  }
}

export type BulkPushResult = { outcomes: XeroPushOutcome[]; sent: number; problems: number };

export async function pushInvoicesToXero(invoiceIds: string[]): Promise<BulkPushResult> {
  const outcomes: XeroPushOutcome[] = [];
  // One at a time -- gentle on Xero's per-minute limit, and each push may
  // create a contact the next invoice for the same customer then reuses.
  for (const id of invoiceIds) outcomes.push(await pushInvoiceToXero(id));
  const sent = outcomes.filter((o) => o.ok && o.action !== "unchanged").length;
  return { outcomes, sent, problems: outcomes.filter((o) => !o.ok).length };
}

/** "When to send: automatically when I send the invoice to the customer" -- called after a successful customer send. Null when the setting (or Xero) says not to. */
export async function autoPushAfterCustomerSend(invoiceId: string): Promise<XeroPushOutcome | null> {
  if (!(await isXeroLinked())) return null;
  const settings = await getXeroSettings();
  if (!settings.saved || settings.sendMode !== "ON_CUSTOMER_SEND") return null;
  return pushInvoiceToXero(invoiceId);
}

/**
 * After the CRM invoice changes (lines, PO, reverse charge): a linked Draft
 * is updated straight away; an Approved/Paid copy is left alone and the
 * invoice page shows the "changed after approval" warning. Never throws --
 * a Xero problem is stored on the invoice, it never blocks the CRM edit.
 */
export async function syncInvoiceEditToXero(invoiceId: string): Promise<XeroPushOutcome | null> {
  try {
    const inv = await db.invoice.findUnique({ where: { id: invoiceId }, select: { xeroInvoiceId: true, xeroStatus: true } });
    if (!inv?.xeroInvoiceId || !(await isXeroLinked())) return null;
    if (inv.xeroStatus && !XERO_EDITABLE_STATUSES.has(inv.xeroStatus)) return null;
    return await pushInvoiceToXero(invoiceId);
  } catch {
    return null;
  }
}

/**
 * CRM void: a Draft in Xero is deleted there too; an Approved/Paid one is
 * left for the owner to void in Xero (voiding an approved invoice is an
 * accounting decision, and may need a credit note instead). Returns a note
 * for the void action's message, or null when nothing applies.
 */
export async function handleCrmVoidInXero(invoiceId: string): Promise<string | null> {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, select: { xeroInvoiceId: true, invoiceNumber: true } });
  if (!inv?.xeroInvoiceId || !(await isXeroLinked())) return null;
  try {
    const xero = await getXeroInvoice(inv.xeroInvoiceId);
    const status = str(xero?.Status);
    if (status === "DRAFT" || status === "SUBMITTED") {
      await xeroRequest<InvoicesResponse>(`/Invoices/${encodeURIComponent(inv.xeroInvoiceId)}`, {
        method: "POST",
        body: { Invoices: [{ InvoiceID: inv.xeroInvoiceId, Status: "DELETED" }] },
      });
      await db.invoice.update({ where: { id: invoiceId }, data: { xeroStatus: "DELETED", xeroSyncedAt: new Date(), xeroSyncError: null } });
      return "Its draft in Xero was deleted too.";
    }
    if (XERO_LOCKED_STATUSES.has(status)) {
      const message = `${inv.invoiceNumber} is approved in Xero -- void it in Xero as well (this app doesn't void approved invoices for you).`;
      await db.invoice.update({ where: { id: invoiceId }, data: { xeroStatus: status, xeroSyncError: message } });
      return message;
    }
    return null;
  } catch (err) {
    const message = `Couldn't update Xero: ${describeXeroError(err)} -- check ${inv.invoiceNumber} in Xero.`;
    await db.invoice.update({ where: { id: invoiceId }, data: { xeroSyncError: message } }).catch(() => undefined);
    return message;
  }
}

/** Admin-only (enforced by the caller): forget the link without touching Xero, e.g. after it was voided in Xero, or a wrong link. */
export async function unlinkInvoiceFromXero(invoiceId: string): Promise<{ previousXeroInvoiceId: string | null }> {
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { xeroInvoiceId: true } });
  await db.invoice.update({ where: { id: invoiceId }, data: { xeroInvoiceId: null, xeroStatus: null, xeroPushedHash: null, xeroSyncError: null, xeroSyncedAt: null } });
  return { previousXeroInvoiceId: inv.xeroInvoiceId };
}

export type InvoiceXeroView = {
  linked: boolean;
  xeroInvoiceId: string | null;
  xeroStatus: string | null;
  xeroSyncedAt: Date | null;
  xeroSyncError: string | null;
  /** The CRM content differs from what was last sent. */
  changedSincePush: boolean;
  /** changedSincePush on an Approved/Paid copy -- the brief's warning. */
  changedAfterApproval: boolean;
};

/** For the invoice page: no Xero call, just the stored link and a local fingerprint comparison. */
export async function getInvoiceXeroView(invoiceId: string): Promise<InvoiceXeroView> {
  const inv = await loadForPush(invoiceId);
  if (!inv) return { linked: false, xeroInvoiceId: null, xeroStatus: null, xeroSyncedAt: null, xeroSyncError: null, changedSincePush: false, changedAfterApproval: false };
  const row = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { xeroSyncedAt: true, xeroSyncError: true } });
  let changedSincePush = false;
  if (inv.xeroInvoiceId && inv.xeroPushedHash) {
    const current = invoiceContentHash(toPayloadInvoice(inv, inv.customer.xeroContactId ?? ""));
    changedSincePush = current !== inv.xeroPushedHash;
  }
  return {
    linked: Boolean(inv.xeroInvoiceId),
    xeroInvoiceId: inv.xeroInvoiceId,
    xeroStatus: inv.xeroStatus,
    xeroSyncedAt: row.xeroSyncedAt,
    xeroSyncError: row.xeroSyncError,
    changedSincePush,
    changedAfterApproval: changedSincePush && XERO_LOCKED_STATUSES.has(inv.xeroStatus ?? ""),
  };
}

// ---------------------------------------------------------------------------
// Section 4.6 -- one-off "Link existing Xero invoices".
// ---------------------------------------------------------------------------

const MAX_PAGES = 30; // 3,000 invoices -- far beyond this business's history; caps the API use of a one-off tool

function toLinkRow(x: XeroInvoiceRaw): XeroInvoiceForLink | null {
  const contact = (x.Contact as Record<string, unknown> | undefined) ?? {};
  const invoiceId = str(x.InvoiceID);
  if (!invoiceId || str(x.Type) !== "ACCREC") return null;
  return { invoiceId, invoiceNumber: str(x.InvoiceNumber), contactId: str(contact.ContactID), contactName: str(contact.Name), total: num(x.Total), status: str(x.Status) };
}

export async function loadInvoiceLinkPlan(): Promise<{ ok: true; plan: InvoiceLinkPlan; xeroCount: number } | { ok: false; message: string }> {
  try {
    const crm = await db.invoice.findMany({
      where: { deletedAt: null, xeroInvoiceId: null, customer: { organisationId: ORG_ID, deletedAt: null } },
      select: { id: true, invoiceNumber: true, amount: true, customer: { select: { name: true, xeroContactId: true } } },
      orderBy: { createdAt: "asc" },
    });
    const xero: XeroInvoiceForLink[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await xeroRequest<InvoicesResponse>("/Invoices", {
        query: { where: 'Type=="ACCREC"', Statuses: "DRAFT,SUBMITTED,AUTHORISED,PAID", page, pageSize: 100, summaryOnly: true },
      });
      const rows = res.Invoices ?? [];
      for (const r of rows) {
        const row = toLinkRow(r);
        if (row) xero.push(row);
      }
      if (rows.length < 100) break;
    }
    const plan = planInvoiceLinks(
      crm.map((c) => ({ id: c.id, invoiceNumber: c.invoiceNumber, amount: Number(c.amount), customerName: c.customer.name, customerXeroContactId: c.customer.xeroContactId })),
      xero
    );
    return { ok: true, plan, xeroCount: xero.length };
  } catch (err) {
    return { ok: false, message: describeXeroError(err) };
  }
}

export type ConfirmLinksResult = { linked: number; skipped: Array<{ invoiceNumber: string; message: string }>; contactsLinked: number };

/** Links exactly the pairs the owner ticked -- each re-checked against Xero first (number still matches, invoice still live). */
export async function confirmInvoiceLinks(pairs: Array<{ invoiceId: string; xeroInvoiceId: string }>): Promise<ConfirmLinksResult> {
  const result: ConfirmLinksResult = { linked: 0, skipped: [], contactsLinked: 0 };
  if (pairs.length === 0) return result;

  const xeroById = new Map<string, XeroInvoiceRaw>();
  for (let i = 0; i < pairs.length; i += 50) {
    const ids = pairs.slice(i, i + 50).map((p) => p.xeroInvoiceId).join(",");
    const res = await xeroRequest<InvoicesResponse>("/Invoices", { query: { IDs: ids, page: 1 } });
    for (const x of res.Invoices ?? []) xeroById.set(str(x.InvoiceID), x);
  }

  for (const pair of pairs) {
    const inv = await db.invoice.findFirst({
      where: { id: pair.invoiceId, deletedAt: null, customer: { organisationId: ORG_ID } },
      select: { id: true, invoiceNumber: true, xeroInvoiceId: true, customerId: true, jobId: true, customer: { select: { xeroContactId: true } } },
    });
    const x = xeroById.get(pair.xeroInvoiceId);
    if (!inv) continue;
    if (inv.xeroInvoiceId) {
      result.skipped.push({ invoiceNumber: inv.invoiceNumber, message: "Already linked." });
      continue;
    }
    const row = x ? toLinkRow(x) : null;
    if (!row || row.status === "DELETED" || row.status === "VOIDED") {
      result.skipped.push({ invoiceNumber: inv.invoiceNumber, message: "No longer a live invoice in Xero." });
      continue;
    }
    if (row.invoiceNumber.trim().toUpperCase() !== inv.invoiceNumber.trim().toUpperCase()) {
      result.skipped.push({ invoiceNumber: inv.invoiceNumber, message: "Invoice numbers no longer match." });
      continue;
    }
    try {
      await saveLink(inv.id, { xeroInvoiceId: row.invoiceId, xeroStatus: row.status, xeroPushedHash: null, xeroSyncError: null });
    } catch (err) {
      result.skipped.push({ invoiceNumber: inv.invoiceNumber, message: err instanceof Error ? err.message : "Couldn't link." });
      continue;
    }
    if (!inv.customer.xeroContactId && row.contactId) {
      await db.customer.update({ where: { id: inv.customerId }, data: { xeroContactId: row.contactId, xeroContactName: row.contactName || null } });
      result.contactsLinked++;
    }
    await timeline(inv, `Invoice ${inv.invoiceNumber} linked to its existing Xero copy`);
    result.linked++;
  }
  return result;
}
