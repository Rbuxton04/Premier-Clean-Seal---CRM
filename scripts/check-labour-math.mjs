// Proof of src/lib/labour-math.ts (Phase 3, section 3). No DB, no Next.
// node --experimental-strip-types scripts/check-labour-math.mjs
import { manDays, isValidHours, hoursBetween, labourTotals, prefillLabour, labourSpan, hasDuplicateLabour } from "../src/lib/labour-math.ts";

let failures = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`}`);
}

// man-days = hours / working-day hours
check("8h at 8h/day = 1 man-day", manDays(8, 8), 1);
check("6h at 8h/day = 0.75", manDays(6, 8), 0.75);
check("10h at 7.5h/day = 1.33", manDays(10, 7.5), 1.33);
check("48h at 8h/day = 6 (2 operatives x 3 days)", manDays(48, 8), 6);
check("0 hours = 0", manDays(0, 8), 0);
check("bad working day falls back to 8", manDays(4, 0), 0.5);

check("valid hours 7.5", isValidHours(7.5), true);
check("0 hours invalid", isValidHours(0), false);
check("25 hours invalid", isValidHours(25), false);
check("3 dp invalid", isValidHours(1.333), false);

check("08:02 -> 16:31 = 8.5h (quarter hours)", hoursBetween(new Date("2026-12-07T08:02:00Z"), new Date("2026-12-07T16:31:00Z")), 8.5);
check("finish before start = 0", hoursBetween(new Date("2026-12-07T16:00:00Z"), new Date("2026-12-07T08:00:00Z")), 0);

// The 3-day, 2-operative scenario at 8h/day: 6 man-days, 120 m, 18 bathrooms.
const rows = [
  { userId: "alex", date: "2026-12-07", hours: 8 }, { userId: "sam", date: "2026-12-07", hours: 8 },
  { userId: "alex", date: "2026-12-08", hours: 8 }, { userId: "sam", date: "2026-12-08", hours: 8 },
  { userId: "alex", date: "2026-12-09", hours: 8 }, { userId: "sam", date: "2026-12-09", hours: 8 },
];
check("totals: 48h, 6 man-days, 2 ops, 3 days, 20 m/md, 3 bathrooms/md",
  labourTotals(rows, 8, { metres: 120, bathrooms: 18 }),
  { hours: 48, manDays: 6, operatives: 2, days: 3, metresPerManDay: 20, bathroomsPerManDay: 3 });
check("rates use exact man-days: 44.5h/8 = 5.5625 md, 120 m -> 21.57 (not 120/5.56 = 21.58)", labourTotals([{ userId: "a", date: "2026-12-07", hours: 44.5 }], 8, { metres: 120 }).metresPerManDay, 21.57);
check("no metres -> null productivity", labourTotals(rows, 8).metresPerManDay, null);
check("no labour -> 0 man-days and null rates", labourTotals([], 8, { metres: 50 }), { hours: 0, manDays: 0, operatives: 0, days: 0, metresPerManDay: null, bathroomsPerManDay: null });

// Pre-fill: bookings at a full day, My day hours win, TBC skipped, extra My day rows added.
check("prefill",
  prefillLabour(
    [{ userId: "alex", date: "2026-12-07" }, { userId: "sam", date: "2026-12-07" }, { userId: null, date: "2026-12-08" }, { userId: "alex", date: "2026-12-08" }],
    [{ userId: "sam", date: "2026-12-07", hours: 6.5 }, { userId: "sam", date: "2026-12-08", hours: 3 }],
    8),
  [
    { userId: "alex", date: "2026-12-07", hours: 8, source: "PLANNED" },
    { userId: "sam", date: "2026-12-07", hours: 6.5, source: "MY_DAY" },
    { userId: "alex", date: "2026-12-08", hours: 8, source: "PLANNED" },
    { userId: "sam", date: "2026-12-08", hours: 3, source: "MY_DAY" },
  ]);
check("prefill uses the org working day (7.5h)", prefillLabour([{ userId: "a", date: "2026-12-07" }], [], 7.5)[0].hours, 7.5);

check("span", labourSpan([{ date: "2026-12-09" }, { date: "2026-12-07" }, { date: "2026-12-08" }]), { first: "2026-12-07", last: "2026-12-09" });
check("span of nothing", labourSpan([]), null);
check("duplicate operative-day detected", hasDuplicateLabour([{ userId: "a", date: "2026-12-07" }, { userId: "a", date: "2026-12-07" }]), true);
check("different days are fine", hasDuplicateLabour([{ userId: "a", date: "2026-12-07" }, { userId: "a", date: "2026-12-08" }]), false);

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll labour-math checks passed.");
