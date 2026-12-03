// Standalone proof of src/lib/due-date-math.ts (Phase 2A, section 5) --
// pure, no DB/Next imports, safe with bare node.
// Run with: node scripts/check-due-date.mjs
import { resolveInvoiceDueDate, paymentTermsInWords } from "../src/lib/due-date-math.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}
function sameDate(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function fmt(d) {
  return d.toISOString().slice(0, 10);
}

// --- Plain days ------------------------------------------------------------
{
  const due = resolveInvoiceDueDate(new Date(2026, 5, 1), { paymentTermsDays: 14, paymentTermsEndOfMonth: false }, 14);
  check("plain 14 days: 1 June -> 15 June", sameDate(due, new Date(2026, 5, 15)), fmt(due));
}

// --- Sector default fallback (paymentTermsDays null) ------------------------
{
  const due = resolveInvoiceDueDate(new Date(2026, 5, 1), { paymentTermsDays: null, paymentTermsEndOfMonth: false }, 30);
  check("null paymentTermsDays falls back to the sector default (30): 1 June -> 1 July", sameDate(due, new Date(2026, 6, 1)), fmt(due));
}
{
  // An explicit override still wins over the sector default.
  const due = resolveInvoiceDueDate(new Date(2026, 5, 1), { paymentTermsDays: 7, paymentTermsEndOfMonth: false }, 30);
  check("an explicit paymentTermsDays overrides the sector default: 1 June -> 8 June", sameDate(due, new Date(2026, 5, 8)), fmt(due));
}

// --- End of month: the brief's own worked example ---------------------------
{
  // Completed 15 March -> end of March (31st) + 30 days = 30 April.
  const due = resolveInvoiceDueDate(new Date(2026, 2, 15), { paymentTermsDays: 30, paymentTermsEndOfMonth: true }, 14);
  check("30 days end of month: 15 March -> 30 April", sameDate(due, new Date(2026, 3, 30)), fmt(due));
}

// --- End of month across different month lengths ----------------------------
{
  // February 2026 is not a leap year -- 28 days, end of Feb is the 28th.
  const due = resolveInvoiceDueDate(new Date(2026, 1, 10), { paymentTermsDays: 14, paymentTermsEndOfMonth: true }, 14);
  check("end of month, non-leap February: 10 Feb -> end of Feb (28th) + 14 days = 14 March", sameDate(due, new Date(2026, 2, 14)), fmt(due));
}
{
  // 2028 IS a leap year -- end of Feb is the 29th.
  const due = resolveInvoiceDueDate(new Date(2028, 1, 10), { paymentTermsDays: 1, paymentTermsEndOfMonth: true }, 14);
  check("end of month, leap February 2028: end of Feb is the 29th, + 1 day = 1 March", sameDate(due, new Date(2028, 2, 1)), fmt(due));
}
{
  // 30-day month (April).
  const due = resolveInvoiceDueDate(new Date(2026, 3, 5), { paymentTermsDays: 0, paymentTermsEndOfMonth: true }, 14);
  check("end of month, 30-day April, +0 days: due is 30 April itself", sameDate(due, new Date(2026, 3, 30)), fmt(due));
}

// --- End of month across the December -> January rollover -------------------
{
  // Completed 15 December -> end of December (31st) + 30 days = 30 January.
  const due = resolveInvoiceDueDate(new Date(2026, 11, 15), { paymentTermsDays: 30, paymentTermsEndOfMonth: true }, 14);
  check("30 days end of month, December -> January: 15 Dec -> 30 Jan (next year)", sameDate(due, new Date(2027, 0, 30)), fmt(due));
}

// --- paymentTermsInWords -----------------------------------------------------
{
  const words = paymentTermsInWords({ paymentTermsDays: 14, paymentTermsEndOfMonth: false }, 14);
  check("plain wording", words === "Payment due within 14 days", words);
}
{
  const words = paymentTermsInWords({ paymentTermsDays: 30, paymentTermsEndOfMonth: true }, 30);
  check("end-of-month wording", words === "Payment due within 30 days of the end of the month", words);
}

console.log(failed ? "\nFAILED" : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
