// Standalone proof of src/lib/cis-math.ts (Phase 2A, section 4) -- pure, no
// DB/Next imports, safe with bare node.
// Run with: node scripts/check-cis.mjs
import { cisRateForStatus, splitLinesByCisCategory, computeCisSnapshot, cisTaxMonthFor, cisTaxYearFor } from "../src/lib/cis-math.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}
function close(a, b, tol = 0.01) {
  return Math.abs(a - b) <= tol;
}

// --- cisRateForStatus: 20%, 30%, 0% for standard/not-registered/gross ----
check("STANDARD -> 20%", cisRateForStatus("STANDARD") === 20, cisRateForStatus("STANDARD"));
check("NOT_REGISTERED -> 30%", cisRateForStatus("NOT_REGISTERED") === 30, cisRateForStatus("NOT_REGISTERED"));
check("GROSS -> 0%", cisRateForStatus("GROSS") === 0, cisRateForStatus("GROSS"));
check("null (not set up yet) -> 30%, the safe default", cisRateForStatus(null) === 30, cisRateForStatus(null));

// --- splitLinesByCisCategory -----------------------------------------------
{
  const lines = [{ total: 400, cisCategory: "LABOUR" }, { total: 100, cisCategory: "MATERIALS" }, { total: 50, cisCategory: "LABOUR" }];
  const r = splitLinesByCisCategory(lines);
  check("labour total sums only LABOUR lines (450)", close(r.cisLabourTotal, 450), r.cisLabourTotal);
  check("materials total sums only MATERIALS lines (100)", close(r.cisMaterialsTotal, 100), r.cisMaterialsTotal);
}

// --- computeCisSnapshot: cisApplies false -> everything null -------------
{
  const s = computeCisSnapshot(false, [{ total: 400, cisCategory: "LABOUR" }], "STANDARD", 500);
  check("cisApplies false: every field is null, not 0 or computed", s.cisRatePercent === null && s.cisLabourTotal === null && s.cisDeductionExpected === null && s.amountDueAfterCis === null, JSON.stringify(s));
}

// --- computeCisSnapshot: 20% at a CIS-registered standard contractor -----
{
  // 400 labour + 100 materials = 500 subtotal (matches amount, no VAT since not registered).
  const s = computeCisSnapshot(true, [{ total: 400, cisCategory: "LABOUR" }, { total: 100, cisCategory: "MATERIALS" }], "STANDARD", 500);
  check("20% case: cisLabourTotal is 400 (materials excluded)", close(s.cisLabourTotal, 400), s.cisLabourTotal);
  check("20% case: cisMaterialsTotal is 100", close(s.cisMaterialsTotal, 100), s.cisMaterialsTotal);
  check("20% case: deduction is 80.00 (20% of 400 labour, NOT of the 500 total)", close(s.cisDeductionExpected, 80), s.cisDeductionExpected);
  check("20% case: amount due after CIS is 420.00 (500 - 80)", close(s.amountDueAfterCis, 420), s.amountDueAfterCis);
}

// --- computeCisSnapshot: 30% unregistered --------------------------------
{
  const s = computeCisSnapshot(true, [{ total: 1000, cisCategory: "LABOUR" }], "NOT_REGISTERED", 1000);
  check("30% case: deduction is 300.00", close(s.cisDeductionExpected, 300), s.cisDeductionExpected);
  check("30% case: amount due after CIS is 700.00", close(s.amountDueAfterCis, 700), s.amountDueAfterCis);
}

// --- computeCisSnapshot: 0% gross payment status -------------------------
{
  const s = computeCisSnapshot(true, [{ total: 1000, cisCategory: "LABOUR" }], "GROSS", 1000);
  check("gross status: deduction is 0.00", close(s.cisDeductionExpected, 0), s.cisDeductionExpected);
  check("gross status: amount due after CIS equals the full amount", close(s.amountDueAfterCis, 1000), s.amountDueAfterCis);
}

// --- computeCisSnapshot: all-materials invoice (no labour to deduct from) ---
{
  const s = computeCisSnapshot(true, [{ total: 250, cisCategory: "MATERIALS" }], "STANDARD", 250);
  check("all-materials: deduction is 0.00 (nothing in the labour base)", close(s.cisDeductionExpected, 0), s.cisDeductionExpected);
  check("all-materials: amount due after CIS equals the full amount", close(s.amountDueAfterCis, 250), s.amountDueAfterCis);
}

// --- cisTaxMonthFor: 6th-to-5th boundaries ---------------------------------
{
  const beforeBoundary = cisTaxMonthFor(new Date(2026, 2, 5)); // 5 March -- still February's tax month
  check("5 March falls in the February tax month", beforeBoundary.key === "2026-02", beforeBoundary.key);
  const onBoundary = cisTaxMonthFor(new Date(2026, 2, 6)); // 6 March -- March's tax month starts
  check("6 March starts the March tax month", onBoundary.key === "2026-03", onBoundary.key);
  const midMonth = cisTaxMonthFor(new Date(2026, 2, 20)); // 20 March -- still March's tax month
  check("20 March is in the March tax month", midMonth.key === "2026-03", midMonth.key);
}

// --- cisTaxYearFor: 6 April boundary ---------------------------------------
{
  const beforeApril6 = cisTaxYearFor(new Date(2027, 2, 15)); // March 2027 -- still the 2026/27 tax year
  check("March 2027 is in the 2026/27 tax year", beforeApril6.key === "2026" && beforeApril6.label === "2026/27", JSON.stringify(beforeApril6));
  const onApril6 = cisTaxYearFor(new Date(2027, 3, 6)); // 6 April 2027 -- the 2027/28 tax year starts
  check("6 April 2027 starts the 2027/28 tax year", onApril6.key === "2027" && onApril6.label === "2027/28", JSON.stringify(onApril6));
}

console.log(failed ? "\nFAILED" : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
