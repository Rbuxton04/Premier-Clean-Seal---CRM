// Standalone proof of the Dashboard "Domestic vs commercial" card's maths
// (Sector Phase 1, section 3) -- src/lib/sector-split-math.ts has no DB/
// Next imports, so it's safe to run with bare node, same pattern as every
// other pure-module check script this project uses. This sandbox has no
// live Postgres to seed and query against (the brief asks for a runtime
// test "against a local seeded database"), so this instead tests the
// exact same maths getSectorSplitReport calls (resolveSectorSplitPeriod,
// buildFigures) against hand-built RawSectorData, covering the brief's
// own three cases: an empty period, a single sector with data (the other
// empty), and both sectors with data -- with the both-sectors case
// checked against a hand calculation, not just "doesn't throw".
// Run with: node scripts/check-sector-split.mjs
import { resolveSectorSplitPeriod, buildFigures } from "../src/lib/sector-split-math.ts";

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

// --- resolveSectorSplitPeriod, all four presets, a fixed "now" ----------
const now = new Date(2026, 5, 15); // 15 June 2026 (month is 0-based)
{
  const month = resolveSectorSplitPeriod("month", now);
  check("month: label", month.label === "This month", month.label);
  check("month: from is the 1st of June", month.from.getMonth() === 5 && month.from.getDate() === 1, month.from.toISOString());
  check("month: to is now", month.to.getTime() === now.getTime(), month.to.toISOString());

  const last3 = resolveSectorSplitPeriod("last3months", now);
  check("last3months: from is the 1st of April (this month and the two before it)", last3.from.getMonth() === 3 && last3.from.getDate() === 1, last3.from.toISOString());

  const last12 = resolveSectorSplitPeriod("last12months", now);
  check("last12months: from is the 1st of July the PREVIOUS year", last12.from.getFullYear() === 2025 && last12.from.getMonth() === 6, last12.from.toISOString());

  const ytd = resolveSectorSplitPeriod("ytd", now);
  check("ytd: from is 1 January this year", ytd.from.getFullYear() === 2026 && ytd.from.getMonth() === 0 && ytd.from.getDate() === 1, ytd.from.toISOString());
}

// --- Case 1: an empty period -- no jobs, no quotes, no materials -------
{
  const empty = { completedJobs: [], materialsCost: 0, quotesSent: 0, quotesWon: 0, lifetimeCustomerJobCounts: new Map() };
  const figures = buildFigures(empty, 0, 0, 0);
  check("empty period: completedJobs is 0", figures.completedJobs === 0, figures.completedJobs);
  check("empty period: avgJobValue is 0, not NaN", figures.avgJobValue === 0, figures.avgJobValue);
  check("empty period: winRatePct is 0, not NaN (0/0)", figures.winRatePct === 0, figures.winRatePct);
  check("empty period: repeatCustomerPct is 0, not NaN (0/0)", figures.repeatCustomerPct === 0, figures.repeatCustomerPct);
  check("empty period: grossMarginPct is null (no jobs to take a % of), not NaN", figures.grossMarginPct === null, figures.grossMarginPct);
  check("empty period: revenueSharePct is 0, not NaN (0/0 total)", figures.revenueSharePct === 0, figures.revenueSharePct);
  check("empty period: jobsSharePct is 0, not NaN (0/0 total)", figures.jobsSharePct === 0, figures.jobsSharePct);
}

// --- Case 2: a single sector has data, the other is completely empty ----
{
  const domesticRaw = {
    completedJobs: [{ customerId: "cus_a", price: 200 }, { customerId: "cus_b", price: 100 }],
    materialsCost: 30,
    quotesSent: 4,
    quotesWon: 2,
    lifetimeCustomerJobCounts: new Map([["cus_a", 1], ["cus_b", 1]]),
  };
  const commercialRaw = { completedJobs: [], materialsCost: 0, quotesSent: 0, quotesWon: 0, lifetimeCustomerJobCounts: new Map() };
  const totalRevenue = 300; // all from domestic
  const totalJobs = 2; // all from domestic

  const domestic = buildFigures(domesticRaw, totalRevenue, totalJobs, 300);
  const commercial = buildFigures(commercialRaw, totalRevenue, totalJobs, 0);

  check("single sector: the sector with data gets 100% revenue share", domestic.revenueSharePct === 100, domestic.revenueSharePct);
  check("single sector: the sector with data gets 100% jobs share", domestic.jobsSharePct === 100, domestic.jobsSharePct);
  check("single sector: the empty sector gets 0% of both shares", commercial.revenueSharePct === 0 && commercial.jobsSharePct === 0, JSON.stringify(commercial));
  check("single sector: the empty sector's figures are all zero/null, no NaN", commercial.avgJobValue === 0 && commercial.winRatePct === 0 && commercial.grossMarginPct === null, JSON.stringify(commercial));
}

// --- Case 3: both sectors have data -- checked against a hand calculation ---
{
  // Domestic: 3 completed jobs, two for the same returning customer (cus_x
  // has 2 lifetime jobs, both within this period; cus_y has 1).
  const domesticRaw = {
    completedJobs: [{ customerId: "cus_x", price: 150 }, { customerId: "cus_x", price: 180 }, { customerId: "cus_y", price: 120 }],
    materialsCost: 90,
    quotesSent: 5,
    quotesWon: 3,
    lifetimeCustomerJobCounts: new Map([["cus_x", 2], ["cus_y", 1]]),
  };
  // Commercial: 1 completed job, materials cost exceeds price (a loss-maker,
  // proving grossMarginAfterMaterials can legitimately go negative).
  const commercialRaw = {
    completedJobs: [{ customerId: "cus_z", price: 400 }],
    materialsCost: 500,
    quotesSent: 2,
    quotesWon: 0,
    lifetimeCustomerJobCounts: new Map([["cus_z", 1]]),
  };

  const domesticRevenue = 450; // independent of completed-job price, per the brief (paid invoices, not job price)
  const commercialRevenue = 400;
  const totalRevenue = domesticRevenue + commercialRevenue;
  const totalJobs = domesticRaw.completedJobs.length + commercialRaw.completedJobs.length; // 3 + 1 = 4

  const domestic = buildFigures(domesticRaw, totalRevenue, totalJobs, domesticRevenue);
  const commercial = buildFigures(commercialRaw, totalRevenue, totalJobs, commercialRevenue);

  // Hand calculation -- domestic: totalPrice = 150+180+120 = 450, avg = 450/3 = 150.
  check("both sectors: domestic avgJobValue = 150.00 (450 / 3 jobs)", close(domestic.avgJobValue, 150), domestic.avgJobValue);
  // 1 of 2 active customers (cus_x) has >1 lifetime job -> 50%.
  check("both sectors: domestic repeatCustomerPct = 50% (1 of 2 active customers is a repeat)", domestic.repeatCustomerPct === 50, domestic.repeatCustomerPct);
  check("both sectors: domestic winRatePct = 60% (3 won of 5 sent)", domestic.winRatePct === 60, domestic.winRatePct);
  check("both sectors: domestic grossMarginAfterMaterials = 360.00 (450 price - 90 materials)", close(domestic.grossMarginAfterMaterials, 360), domestic.grossMarginAfterMaterials);
  check("both sectors: domestic revenueSharePct = 53% (450 / 850)", domestic.revenueSharePct === Math.round((450 / 850) * 100), domestic.revenueSharePct);
  check("both sectors: domestic jobsSharePct = 75% (3 of 4 completed jobs)", domestic.jobsSharePct === 75, domestic.jobsSharePct);

  // Commercial: a loss-making period -- materials (500) exceed job price (400).
  check("both sectors: commercial grossMarginAfterMaterials is negative (-100.00)", close(commercial.grossMarginAfterMaterials, -100), commercial.grossMarginAfterMaterials);
  check("both sectors: commercial grossMarginPct is negative, not clamped to 0/null", commercial.grossMarginPct === Math.round((-100 / 400) * 100), commercial.grossMarginPct);
  check("both sectors: commercial winRatePct = 0% (0 won of 2 sent)", commercial.winRatePct === 0, commercial.winRatePct);
  check("both sectors: commercial jobsSharePct = 25% (1 of 4 completed jobs)", commercial.jobsSharePct === 25, commercial.jobsSharePct);
  check("both sectors: the two jobsSharePcts add up to 100%", domestic.jobsSharePct + commercial.jobsSharePct === 100, domestic.jobsSharePct + commercial.jobsSharePct);
}

console.log(failed ? "\nFAILED" : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
