// Standalone proof of src/lib/invoice-line-math.ts (Phase 2A, section 2) --
// pure, no DB/Next imports, safe with bare node.
// Run with: node scripts/check-invoice-line-math.mjs
import { lineTotal, sumLineTotals, computeTotalsFromLines, dayRateLineTotal, isBelowMinMetresPerOperative } from "../src/lib/invoice-line-math.ts";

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

check("lineTotal: 2.5 x 12.40 = 31.00", close(lineTotal(2.5, 12.4), 31), lineTotal(2.5, 12.4));
check("lineTotal: rounds to the penny (3 x 3.333)", close(lineTotal(3, 3.333), 10.0), lineTotal(3, 3.333));

check("sumLineTotals: adds several lines", close(sumLineTotals([{ total: 100 }, { total: -50 }, { total: 20 }]), 70), sumLineTotals([{ total: 100 }, { total: -50 }, { total: 20 }]));

// --- computeTotalsFromLines ------------------------------------------------
{
  const notRegistered = computeTotalsFromLines([{ total: 150 }, { total: -50 }], { vatRegistered: false, vatRatePercent: 20 });
  check("not VAT registered: subtotal 100, vatAmount 0, total 100", close(notRegistered.subtotal, 100) && close(notRegistered.vatAmount, 0) && close(notRegistered.total, 100), JSON.stringify(notRegistered));
  check("not VAT registered: vatApplied is false", notRegistered.vatApplied === false, notRegistered.vatApplied);
}
{
  const registered = computeTotalsFromLines([{ total: 150 }, { total: -50 }], { vatRegistered: true, vatRatePercent: 20 });
  check("VAT registered at 20%: subtotal 100, vatAmount 20, total 120", close(registered.subtotal, 100) && close(registered.vatAmount, 20) && close(registered.total, 120), JSON.stringify(registered));
}

// --- dayRateLineTotal -------------------------------------------------------
check("day rate: 2 operatives x 1 day x 180 = 360", close(dayRateLineTotal(2, 1, 180), 360), dayRateLineTotal(2, 1, 180));
check("day rate: 3 operatives x 2 days x 150 = 900", close(dayRateLineTotal(3, 2, 150), 900), dayRateLineTotal(3, 2, 150));

// --- isBelowMinMetresPerOperative -------------------------------------------
check("below 125/operative: 100m with 1 operative -> hint shows", isBelowMinMetresPerOperative(100, 1, 125) === true, "expected true");
check("at the line: exactly 125m with 1 operative -> no hint (not strictly below)", isBelowMinMetresPerOperative(125, 1, 125) === false, "expected false");
check("comfortably above: 300m with 2 operatives (150/op) -> no hint", isBelowMinMetresPerOperative(300, 2, 125) === false, "expected false");
check("nothing measured yet: 0m -> no hint (never nags an empty quote)", isBelowMinMetresPerOperative(0, 1, 125) === false, "expected false");
check("zero operatives entered -> no hint (avoid a divide-by-zero false positive)", isBelowMinMetresPerOperative(50, 0, 125) === false, "expected false");

console.log(failed ? "\nFAILED" : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
