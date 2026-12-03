// Phase 2B, section 4 -- the CRM invoice -> Xero ACCREC invoice body. Pure
// (node:crypto only, for the fingerprint), so
// scripts/check-xero-invoice-payload.mjs proves the number, reference,
// lines, accounts, tax and deposit handling directly.
//
// Rules from the brief:
//  * InvoiceNumber = the CRM's own number; Reference = the PO number.
//  * One Xero line per CRM line: description, quantity, unit amount,
//    account by cisCategory (labour/materials), tax type for the invoice.
//    The deposit deduction is already a negative CRM line
//    (kind DEPOSIT_DEDUCTION) and goes across as one, unchanged.
//  * CIS is NOT a line: the invoice goes at full value; the deduction is
//    recorded when payment comes back (section 5).
//  * Amounts are tax-exclusive, as everywhere in the CRM (VAT is added on
//    the subtotal), so LineAmountTypes is always "Exclusive" and the tax
//    type decides the VAT: no-VAT rate while not registered, VAT rate when
//    the invoice snapshot says VAT applied, reverse-charge rate when the
//    invoice is marked reverse charge.

import { createHash } from "node:crypto";

export type PayloadLine = {
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  kind: "STANDARD" | "DAY_RATE" | "DEPOSIT_DEDUCTION";
  cisCategory: "LABOUR" | "MATERIALS";
};

export type PayloadMapping = {
  labourAccountCode: string | null;
  materialsAccountCode: string | null;
  noVatTaxType: string | null;
  vatTaxType: string | null;
  reverseChargeTaxType: string | null;
  sendStatus: "DRAFT" | "AUTHORISED";
  brandingThemeId: string | null;
};

export type PayloadInvoice = {
  invoiceNumber: string;
  poNumber: string | null;
  issuedAt: Date;
  dueDate: Date;
  contactId: string;
  vatApplied: boolean;
  reverseCharge: boolean;
  lines: PayloadLine[];
};

export type XeroInvoiceBody = {
  Type: "ACCREC";
  Contact: { ContactID: string };
  InvoiceNumber: string;
  Reference?: string;
  Date: string;
  DueDate: string;
  LineAmountTypes: "Exclusive";
  Status: "DRAFT" | "AUTHORISED";
  BrandingThemeID?: string;
  LineItems: Array<{ Description: string; Quantity: number; UnitAmount: number; AccountCode: string; TaxType: string }>;
};

export type PayloadResult = { ok: true; body: XeroInvoiceBody; hash: string } | { ok: false; problems: string[] };

/** The calendar date in the UK -- an invoice issued at 00:30 BST on 1 July is dated 1 July, not 30 June (UTC). */
export function toXeroDate(d: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function taxTypeFor(invoice: Pick<PayloadInvoice, "vatApplied" | "reverseCharge">, mapping: PayloadMapping): { taxType: string | null; which: "reverse charge" | "VAT" | "no-VAT" } {
  if (invoice.reverseCharge) return { taxType: mapping.reverseChargeTaxType, which: "reverse charge" };
  if (invoice.vatApplied) return { taxType: mapping.vatTaxType, which: "VAT" };
  return { taxType: mapping.noVatTaxType, which: "no-VAT" };
}

/**
 * Fingerprint of the invoice's own CONTENT as sent: number, PO, dates,
 * contact, VAT/reverse-charge mode and every line. Deliberately excludes
 * the mapping (account codes, tax-rate codes, branding, Draft/Approved):
 * changing a setting isn't "the invoice changed in the CRM", and must not
 * flag every approved invoice. Key order is fixed by construction.
 */
export function invoiceContentHash(invoice: PayloadInvoice): string {
  const content = {
    n: invoice.invoiceNumber,
    r: invoice.poNumber?.trim() || null,
    d: toXeroDate(invoice.issuedAt),
    due: toXeroDate(invoice.dueDate),
    c: invoice.contactId,
    v: invoice.vatApplied,
    rc: invoice.reverseCharge,
    l: invoice.lines.map((l) => [l.description.trim(), l.quantity, l.unitPrice, l.cisCategory, l.kind]),
  };
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export function buildXeroInvoiceBody(invoice: PayloadInvoice, mapping: PayloadMapping): PayloadResult {
  const problems: string[] = [];
  const tax = taxTypeFor(invoice, mapping);
  if (!tax.taxType) problems.push(`Choose the Xero tax rate for ${tax.which} invoices in Settings -> Integrations.`);
  if (invoice.lines.length === 0) problems.push("The invoice has no lines.");
  const needsLabour = invoice.lines.some((l) => l.cisCategory === "LABOUR");
  const needsMaterials = invoice.lines.some((l) => l.cisCategory === "MATERIALS");
  if (needsLabour && !mapping.labourAccountCode) problems.push("Choose the Xero sales account for labour lines in Settings -> Integrations.");
  if (needsMaterials && !mapping.materialsAccountCode) problems.push("Choose the Xero sales account for materials lines in Settings -> Integrations.");
  if (!invoice.contactId) problems.push("The customer isn't linked to a Xero contact.");
  if (invoice.invoiceNumber.length > 255) problems.push("The invoice number is too long for Xero.");
  if (problems.length > 0) return { ok: false, problems };

  const body: XeroInvoiceBody = {
    Type: "ACCREC",
    Contact: { ContactID: invoice.contactId },
    InvoiceNumber: invoice.invoiceNumber,
    ...(invoice.poNumber?.trim() ? { Reference: invoice.poNumber.trim().slice(0, 255) } : {}),
    Date: toXeroDate(invoice.issuedAt),
    DueDate: toXeroDate(invoice.dueDate),
    LineAmountTypes: "Exclusive",
    Status: mapping.sendStatus,
    ...(mapping.brandingThemeId ? { BrandingThemeID: mapping.brandingThemeId } : {}),
    LineItems: invoice.lines.map((l) => ({
      // Xero requires a description; a blank CRM line still needs one.
      Description: (l.description.trim() || (l.kind === "DEPOSIT_DEDUCTION" ? "Less: deposit paid" : "Item")).slice(0, 4000),
      Quantity: l.quantity,
      UnitAmount: l.unitPrice,
      AccountCode: (l.cisCategory === "MATERIALS" ? mapping.materialsAccountCode : mapping.labourAccountCode) as string,
      TaxType: tax.taxType as string,
    })),
  };
  return { ok: true, body, hash: invoiceContentHash(invoice) };
}

/** Sum of the lines as Xero will compute them (before tax) -- for the post-push total check. */
export function expectedLineTotal(lines: PayloadLine[]): number {
  return +lines.reduce((s, l) => s + +(l.quantity * l.unitPrice).toFixed(2), 0).toFixed(2);
}

/** Xero JSON dates come as "/Date(1733184000000+0000)/" or ISO strings. */
export function parseXeroDate(value: unknown): Date | null {
  if (typeof value !== "string" || value === "") return null;
  const ms = /\/Date\((-?\d+)([+-]\d{4})?\)\//.exec(value);
  if (ms) return new Date(Number(ms[1]));
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const XERO_EDITABLE_STATUSES = new Set(["DRAFT"]);
export const XERO_LOCKED_STATUSES = new Set(["SUBMITTED", "AUTHORISED", "PAID"]);
export const XERO_GONE_STATUSES = new Set(["VOIDED", "DELETED"]);
