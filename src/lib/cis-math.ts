// Phase 2A, section 4 -- CIS (Construction Industry Scheme) maths. Pure, no
// DB/Next imports, so both invoice.service.ts (the only writer of these
// fields) and scripts/check-cis.mjs call this exact code. Premier Clean &
// Seal is always the SUBCONTRACTOR here: a CIS contractor who pays this
// business deducts tax from the LABOUR part of the payment only, never
// from VAT or from materials the subcontractor itself paid for. Rates per
// gov.uk, checked 2 Dec 2026.

export type CisStatus = "NOT_REGISTERED" | "STANDARD" | "GROSS";

/** 30% unregistered-or-unverified, 20% standard registration, 0% gross payment status. A null org cisStatus (not set up yet in Settings) is treated the same as NOT_REGISTERED -- the safe HMRC-default assumption, never understating what might be withheld. */
export function cisRateForStatus(status: CisStatus | null): number {
  if (status === "GROSS") return 0;
  if (status === "STANDARD") return 20;
  return 30;
}

export type CisLineInput = { total: number; cisCategory: "LABOUR" | "MATERIALS" };

/** Splits the invoice's CURRENT lines by category -- the CIS base is cisLabourTotal only, never materials or (since line totals are always the pre-VAT basis established in section 2) VAT. */
export function splitLinesByCisCategory(lines: CisLineInput[]): { cisLabourTotal: number; cisMaterialsTotal: number } {
  let labour = 0;
  let materials = 0;
  for (const l of lines) {
    if (l.cisCategory === "MATERIALS") materials += l.total;
    else labour += l.total;
  }
  return { cisLabourTotal: +labour.toFixed(2), cisMaterialsTotal: +materials.toFixed(2) };
}

export type CisSnapshot = {
  cisApplies: boolean;
  cisRatePercent: number | null;
  cisLabourTotal: number | null;
  cisMaterialsTotal: number | null;
  cisDeductionExpected: number | null;
  amountDueAfterCis: number | null;
};

/**
 * The full invoice CIS snapshot -- set at creation (completion.service.ts)
 * and recomputed whenever lines change while the invoice is still
 * editable (invoice.service.ts's recomputeInvoiceTotalsFromLines). Every
 * field is null when cisApplies is false, so nothing CIS-related is ever
 * mistakenly shown for a domestic or non-CIS-contractor invoice.
 */
export function computeCisSnapshot(cisApplies: boolean, lines: CisLineInput[], orgCisStatus: CisStatus | null, amount: number): CisSnapshot {
  if (!cisApplies) {
    return { cisApplies: false, cisRatePercent: null, cisLabourTotal: null, cisMaterialsTotal: null, cisDeductionExpected: null, amountDueAfterCis: null };
  }
  const rate = cisRateForStatus(orgCisStatus);
  const { cisLabourTotal, cisMaterialsTotal } = splitLinesByCisCategory(lines);
  const cisDeductionExpected = +(cisLabourTotal * (rate / 100)).toFixed(2);
  const amountDueAfterCis = +(amount - cisDeductionExpected).toFixed(2);
  return { cisApplies: true, cisRatePercent: rate, cisLabourTotal, cisMaterialsTotal, cisDeductionExpected, amountDueAfterCis };
}

// --- CIS tax month / tax year grouping (Finance -> CIS page) --------------

/** HMRC's CIS tax month runs the 6th of one calendar month to the 5th of the next -- e.g. 6 March to 5 April is "March". Returns a sortable key ("2026-03") and a display label. */
export function cisTaxMonthFor(date: Date): { key: string; label: string } {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-based
  // On or after the 6th: this calendar month's tax month. Before the 6th: the previous calendar month's tax month (which runs into this one).
  const taxMonthDate = date.getDate() >= 6 ? new Date(year, month, 1) : new Date(year, month - 1, 1);
  const key = `${taxMonthDate.getFullYear()}-${String(taxMonthDate.getMonth() + 1).padStart(2, "0")}`;
  const label = taxMonthDate.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return { key, label };
}

/** HMRC's tax year runs 6 April to 5 April -- e.g. 6 April 2026 to 5 April 2027 is "2026/27". */
export function cisTaxYearFor(date: Date): { key: string; label: string } {
  const year = date.getFullYear();
  const isBeforeApril6 = date.getMonth() < 3 || (date.getMonth() === 3 && date.getDate() < 6);
  const startYear = isBeforeApril6 ? year - 1 : year;
  return { key: String(startYear), label: `${startYear}/${String((startYear + 1) % 100).padStart(2, "0")}` };
}
