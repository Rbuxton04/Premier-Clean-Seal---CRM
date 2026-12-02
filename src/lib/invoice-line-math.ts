// Phase 2A, section 2 -- the one place subtotal/VAT/total get recomputed
// from a set of line items, for both quotes and invoices. Pure, no DB, so
// it's safe in a Client Component (quote-builder.tsx can't import
// src/lib/settings.ts's applyVat -- that file also exports getOrgSettings,
// which touches the DB at module scope -- so this is deliberately its own
// small, duplicate implementation, same reason quote-builder.tsx already
// has its own local computeTotals for the live preview). Always round to
// the penny with toFixed(2), and only here.

export type LineForTotal = { quantity: number; unitPrice: number };

export function lineTotal(quantity: number, unitPrice: number): number {
  return +(quantity * unitPrice).toFixed(2);
}

export function sumLineTotals(lines: Array<{ total: number }>): number {
  return +lines.reduce((sum, l) => sum + l.total, 0).toFixed(2);
}

export type VatSettings = { vatRegistered: boolean; vatRatePercent: number };
export type ComputedTotals = { subtotal: number; vatApplied: boolean; vatRatePercent: number; vatAmount: number; total: number };

export function computeTotalsFromLines(lines: Array<{ total: number }>, vat: VatSettings): ComputedTotals {
  const subtotal = sumLineTotals(lines);
  const rate = vat.vatRegistered ? vat.vatRatePercent : 0;
  const vatAmount = +(subtotal * (rate / 100)).toFixed(2);
  return { subtotal, vatApplied: vat.vatRegistered, vatRatePercent: rate, vatAmount, total: +(subtotal + vatAmount).toFixed(2) };
}

/** Day rate line (section 2.5): operatives x days x the owner's own per-operative rate, rounded to the penny. */
export function dayRateLineTotal(operatives: number, days: number, ratePerOperativeGbp: number): number {
  return lineTotal(operatives * days, ratePerOperativeGbp);
}

/**
 * Section 2.5's below-125m hint: total metres (summed from any "metres"-
 * unit lines) divided by the operatives entered, compared to the owner's
 * minMetresPerOperative rule. Returns false (no hint) whenever there's
 * nothing measured yet, so an empty/new quote never nags.
 */
export function isBelowMinMetresPerOperative(totalMetres: number, operatives: number, minMetresPerOperative: number): boolean {
  if (totalMetres <= 0 || operatives <= 0) return false;
  return totalMetres / operatives < minMetresPerOperative;
}
