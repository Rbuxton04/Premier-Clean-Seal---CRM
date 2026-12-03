// Phase 2A, section 5 -- the one function that decides an invoice's due
// date, used both at completion (completion.service.ts, replacing the
// Phase 1 seam that only ever used the sector default) and whenever a
// customer's own terms change on a still-unsent invoice. Pure, no DB, so
// it's safe in a Client Component and tested standalone in
// scripts/check-due-date.mjs.

export type PaymentTerms = {
  /** null means "use the sector default" (SectorDefaults.invoiceDueDays). */
  paymentTermsDays: number | null;
  /** Changes what the days count FROM -- the end of completedAt's month, not completedAt itself. */
  paymentTermsEndOfMonth: boolean;
};

/**
 * "30 days end of month": completed 15 March -> due 30 April (end of
 * March = 31st, + 30 days). Handles every month length and the
 * December -> January rollover the same way, since it's plain Date
 * arithmetic (setDate), never manual month-length tables.
 */
export function resolveInvoiceDueDate(completedAt: Date, terms: PaymentTerms, sectorDefaultDays: number): Date {
  const days = terms.paymentTermsDays ?? sectorDefaultDays;
  const base = terms.paymentTermsEndOfMonth
    ? new Date(completedAt.getFullYear(), completedAt.getMonth() + 1, 0) // day 0 of next month = last day of this month
    : new Date(completedAt.getFullYear(), completedAt.getMonth(), completedAt.getDate());
  const due = new Date(base);
  due.setDate(due.getDate() + days);
  return due;
}

/** "Payment due within 30 days of the end of the month" / "Payment due within 14 days" -- the words shown on the invoice next to the due date. */
export function paymentTermsInWords(terms: PaymentTerms, resolvedDays: number): string {
  return terms.paymentTermsEndOfMonth
    ? `Payment due within ${resolvedDays} days of the end of the month`
    : `Payment due within ${resolvedDays} days`;
}
