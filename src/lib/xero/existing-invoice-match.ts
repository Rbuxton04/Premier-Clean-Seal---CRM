// Phase 2B, section 4.6 -- the one-off "Link existing Xero invoices" tool.
// Matches CRM invoices that aren't linked yet to invoices already in Xero,
// by invoice number (and contact). Pure, so
// scripts/check-xero-existing-invoice-match.mjs proves it. Nothing is
// linked from here -- the result is shown for the owner to confirm, and
// only confident matches are pre-ticked.

export type CrmInvoiceForLink = {
  id: string;
  invoiceNumber: string;
  amount: number;
  customerName: string;
  customerXeroContactId: string | null;
};

export type XeroInvoiceForLink = {
  invoiceId: string;
  invoiceNumber: string;
  contactId: string;
  contactName: string;
  total: number;
  status: string;
};

export type InvoiceLinkCandidate = {
  crm: CrmInvoiceForLink;
  xero: XeroInvoiceForLink;
  /** Pre-ticked: same number, contact agrees (or the customer has no Xero contact yet), same total. */
  confident: boolean;
  notes: string[];
};

export type InvoiceLinkPlan = {
  matches: InvoiceLinkCandidate[];
  /** CRM invoices with no Xero invoice of the same number -- only pushed if the owner selects them. */
  unmatched: CrmInvoiceForLink[];
  /** The same number appears on more than one live Xero invoice -- never auto-matched. */
  ambiguous: Array<{ crm: CrmInvoiceForLink; xero: XeroInvoiceForLink[] }>;
};

export function normaliseInvoiceNumber(n: string): string {
  return n.trim().toUpperCase().replace(/\s+/g, "");
}

export function planInvoiceLinks(crm: CrmInvoiceForLink[], xero: XeroInvoiceForLink[]): InvoiceLinkPlan {
  const live = xero.filter((x) => x.status !== "DELETED" && x.status !== "VOIDED");
  const byNumber = new Map<string, XeroInvoiceForLink[]>();
  for (const x of live) {
    const key = normaliseInvoiceNumber(x.invoiceNumber);
    if (!key) continue;
    byNumber.set(key, [...(byNumber.get(key) ?? []), x]);
  }

  const plan: InvoiceLinkPlan = { matches: [], unmatched: [], ambiguous: [] };
  for (const inv of crm) {
    const found = byNumber.get(normaliseInvoiceNumber(inv.invoiceNumber)) ?? [];
    if (found.length === 0) {
      plan.unmatched.push(inv);
      continue;
    }
    // Prefer the one whose contact agrees, when the customer is already linked.
    const sameContact = inv.customerXeroContactId ? found.filter((x) => x.contactId === inv.customerXeroContactId) : [];
    const pool = sameContact.length > 0 ? sameContact : found;
    if (pool.length > 1) {
      plan.ambiguous.push({ crm: inv, xero: pool });
      continue;
    }
    const x = pool[0];
    const notes: string[] = [];
    const contactAgrees = !inv.customerXeroContactId || inv.customerXeroContactId === x.contactId;
    if (!contactAgrees) notes.push(`In Xero it's for ${x.contactName}, but this customer is linked to a different Xero contact.`);
    if (!inv.customerXeroContactId) notes.push(`Linking also links ${inv.customerName} to the Xero contact ${x.contactName}.`);
    const totalAgrees = Math.abs(inv.amount - x.total) < 0.005;
    if (!totalAgrees) notes.push(`Totals differ: CRM ${inv.amount.toFixed(2)}, Xero ${x.total.toFixed(2)}.`);
    plan.matches.push({ crm: inv, xero: x, confident: contactAgrees && totalAgrees, notes });
  }
  return plan;
}
