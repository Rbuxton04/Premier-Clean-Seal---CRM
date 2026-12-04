// Proof of src/lib/crew-metrics.ts (Phase 3, section 4). No DB, no Next.
// node --experimental-strip-types scripts/check-crew-metrics.mjs
import { priceExVat, poundsPerManDay, productivity, utilisationPct, weekStrip, monthRange, mondayOf, perOperative } from "../src/lib/crew-metrics.ts";

let failures = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`}`);
}

check("no VAT on the quote: price unchanged", priceExVat(1200, 1200, 1200), 1200);
check("20% VAT: 1440 inc -> 1200 ex", priceExVat(1440, 1440, 1200), 1200);
check("price changed after conversion keeps the ratio: 1800 inc -> 1500 ex", priceExVat(1800, 1440, 1200), 1500);
check("no quote: price taken as ex VAT", priceExVat(950), 950);

// Hand calculation, 8h working day:
//  A domestic  £600 ex,  8h  (1 md)            -> £600/md
//  B commercial £2400 ex, 48h (6 md)           -> £400/md
//  C commercial £1000 ex, no labour            -> excluded
//  all: 3000 / 7 md = 428.57
const jobs = [
  { jobId: "A", sector: "DOMESTIC", priceExVat: 600, hours: 8, metres: 30, bathrooms: 1 },
  { jobId: "B", sector: "COMMERCIAL", priceExVat: 2400, hours: 48, metres: 120, bathrooms: 18 },
  { jobId: "C", sector: "COMMERCIAL", priceExVat: 1000, hours: 0, metres: 50, bathrooms: 0 },
];
const ppmd = poundsPerManDay(jobs, 8);
check("all: 3000 / 7 md = 428.57", ppmd.all, { revenue: 3000, manDays: 7, jobs: 2, perManDay: 428.57 });
check("domestic: 600 / 1 md", ppmd.DOMESTIC.perManDay, 600);
check("commercial: 2400 / 6 md = 400 (C excluded)", ppmd.COMMERCIAL, { revenue: 2400, manDays: 6, jobs: 1, perManDay: 400 });
check("excluded count", ppmd.excluded, 1);
check("nothing with labour -> null", poundsPerManDay([jobs[2]], 8).all.perManDay, null);
check("7.5h day: B alone = 2400 / 6.4 md = 375", poundsPerManDay([jobs[1]], 7.5).all.perManDay, 375);

check("productivity: 150 m / 7 md = 21.43; 19 bathrooms / 7 md = 2.71", productivity(jobs, 8), { metresPerManDay: 21.43, bathroomsPerManDay: 2.71, jobsWithMetres: 2, jobsWithBathrooms: 2 });

// Worked utilisation: 3 operatives x 20 working days - 3 days off = 57 available; 42.5 worked -> 74.6%
check("utilisation 42.5 / 57 = 74.6%", utilisationPct(42.5, 57), 74.6);
check("no availability -> null", utilisationPct(3, 0), null);
check("4-week strip (TBC kept separate)",
  weekStrip([{ weekStart: "2026-12-07", available: 15, booked: 12, tbc: 2 }, { weekStart: "2026-12-14", available: 15, booked: 6, tbc: 0 },
    { weekStart: "2026-12-21", available: 9, booked: 0, tbc: 3 }, { weekStart: "2026-12-28", available: 0, booked: 0, tbc: 0 }]).map((w) => [w.pct, w.tbc]),
  [[80, 2], [40, 0], [0, 3], [null, 0]]);

check("this month", monthRange("2026-12-04", 0), { start: "2026-12-01", end: "2026-12-31" });
check("last month", monthRange("2026-12-04", -1), { start: "2026-11-01", end: "2026-11-30" });
check("last month across a year", monthRange("2027-01-15", -1), { start: "2026-12-01", end: "2026-12-31" });
check("February in a leap year", monthRange("2028-03-01", -1), { start: "2028-02-01", end: "2028-02-29" });
check("Monday of a Friday", mondayOf("2026-12-04"), "2026-11-30");
check("Monday of a Sunday", mondayOf("2026-12-06"), "2026-11-30");

// Per operative: job B shared by hours (alex 24h, sam 24h -> £1200 each); A is alex only.
const rows = perOperative(
  [{ userId: "alex", name: "Alex", available: 19 }, { userId: "sam", name: "Sam", available: 18 }],
  [{ userId: "alex", jobId: "A", hours: 8 }, { userId: "alex", jobId: "B", hours: 24 }, { userId: "sam", jobId: "B", hours: 24 }],
  { A: 600, B: 2400 }, 8, { alex: 32, sam: 24 });
check("alex: 4 md worked, 21.1%, 2 jobs, £1800 share, £450/md", rows[0], { userId: "alex", name: "Alex", manDaysWorked: 4, available: 19, utilisation: 21.1, jobs: 2, revenueShare: 1800, perManDay: 450 });
check("sam: 3 md, 16.7%, £1200, £400/md", [rows[1].manDaysWorked, rows[1].utilisation, rows[1].revenueShare, rows[1].perManDay], [3, 16.7, 1200, 400]);
check("shares add up to the company revenue", rows[0].revenueShare + rows[1].revenueShare, 3000);

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll crew-metrics checks passed.");
