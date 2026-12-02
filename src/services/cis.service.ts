import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { cisTaxMonthFor, cisTaxYearFor } from "@/lib/cis-math";

// Phase 2A, section 4.7 -- the Finance -> CIS page. Grouped by INVOICE
// (not by raw payment row): each CIS-applicable invoice with at least one
// payment that actually carried a CIS deduction becomes one row, keyed by
// the tax month/year of its LATEST such payment -- the point its
// deduction was actually confirmed, which is what a contractor's own
// monthly CIS statement would date it by. gross/materials/labour come
// from the invoice's own CIS snapshot (set at creation, kept in step with
// its lines); deducted/received are summed across every one of its CIS-
// bearing payments, since a single invoice can be settled over more than
// one payment.
export type CisLedgerRow = {
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  taxMonthKey: string;
  taxMonthLabel: string;
  taxYearKey: string;
  taxYearLabel: string;
  gross: number;
  materials: number;
  labour: number;
  deducted: number;
  received: number;
};

export async function getCisLedger(): Promise<CisLedgerRow[]> {
  const invoices = await db.invoice.findMany({
    where: { customer: { organisationId: ORG_ID }, cisApplies: true, deletedAt: null },
    include: {
      customer: { select: { id: true, name: true } },
      payments: { where: { deletedAt: null, cisDeducted: { gt: 0 } }, orderBy: { paidOn: "asc" } },
    },
  });

  const rows: CisLedgerRow[] = [];
  for (const inv of invoices) {
    if (inv.payments.length === 0) continue; // CIS applies, but nothing has actually been deducted/confirmed yet.

    const latestPaidOn = inv.payments[inv.payments.length - 1].paidOn;
    const deducted = +inv.payments.reduce((sum, p) => sum + Number(p.cisDeducted), 0).toFixed(2);
    const received = +inv.payments.reduce((sum, p) => sum + Number(p.amount), 0).toFixed(2);
    const labour = Number(inv.cisLabourTotal ?? 0);
    const materials = Number(inv.cisMaterialsTotal ?? 0);
    const taxMonth = cisTaxMonthFor(latestPaidOn);
    const taxYear = cisTaxYearFor(latestPaidOn);

    rows.push({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      customerId: inv.customer.id,
      customerName: inv.customer.name,
      taxMonthKey: taxMonth.key,
      taxMonthLabel: taxMonth.label,
      taxYearKey: taxYear.key,
      taxYearLabel: taxYear.label,
      gross: +(labour + materials).toFixed(2),
      materials,
      labour,
      deducted,
      received,
    });
  }

  return rows.sort((a, b) => (a.taxMonthKey < b.taxMonthKey ? 1 : a.taxMonthKey > b.taxMonthKey ? -1 : a.customerName.localeCompare(b.customerName)));
}

// Same plain, dependency-free CSV convention as finance.service.ts's own
// csvEscape/toCsv (not exported there, so mirrored here).
function csvEscape(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCsv(headers: string[], rows: Array<Array<string | number>>): string {
  return [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");
}

export function buildCisCsv(rows: CisLedgerRow[]): string {
  const headers = ["Tax month", "Tax year", "Contractor", "Invoice", "Gross", "Materials", "Labour", "Deducted", "Received"];
  const body = rows.map((r) => [
    r.taxMonthLabel, r.taxYearLabel, r.customerName, r.invoiceNumber,
    r.gross.toFixed(2), r.materials.toFixed(2), r.labour.toFixed(2), r.deducted.toFixed(2), r.received.toFixed(2),
  ]);
  return toCsv(headers, body);
}
