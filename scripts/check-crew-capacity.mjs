// Standalone proof of src/lib/crew-capacity.ts (Phase 3, section 1.5) --
// available operative-days excluding non-working weekdays, bank holidays and
// absences; working-day runs and shifts; GOV.UK bank holiday parsing.
// Run with: node --experimental-strip-types scripts/check-crew-capacity.mjs
import {
  availableOperativeDays, workingDaysFrom, addWorkingDays, shiftByWorkingDays, workingDaysBetween, isWorkingDay,
  nonWorkingReason, isoWeekday, parseGovUkBankHolidays,
} from "../src/lib/crew-capacity.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

// Dec 2026: Mon 7 ... Fri 11, Mon 14 ... Fri 18, Mon 21 ... Thu 24, Fri 25 Christmas, Mon 28 Boxing Day (substitute).
const pattern = { workingWeekdays: [1, 2, 3, 4, 5], bankHolidays: ["2026-12-25", "2026-12-28"], countBankHolidays: true };
const A = { userId: "a" }, B = { userId: "b" };

check("isoWeekday Mon 7 Dec 2026 = 1", isoWeekday("2026-12-07") === 1, isoWeekday("2026-12-07"));
check("isoWeekday Sun 13 Dec 2026 = 7", isoWeekday("2026-12-13") === 7, isoWeekday("2026-12-13"));

{
  const r = availableOperativeDays("2026-12-07", "2026-12-13", [A, B], [], pattern);
  check("weekends: full Mon-Sun week, 2 operatives = 10", r.total === 10 && r.workingDates.length === 5, JSON.stringify(r));
}
{
  const r = availableOperativeDays("2026-12-21", "2026-12-27", [A, B], [], pattern);
  check("bank holiday: Christmas week = 4 days x 2 = 8", r.total === 8 && !r.workingDates.includes("2026-12-25"), JSON.stringify(r));
  const off = availableOperativeDays("2026-12-21", "2026-12-27", [A, B], [], { ...pattern, countBankHolidays: false });
  check("bank holidays switched off -> 5 x 2 = 10", off.total === 10, JSON.stringify(off));
}
{
  // A off Thu 10 -> Tue 15 (across the weekend): loses Thu, Fri, Mon, Tue = 4 working days.
  const r = availableOperativeDays("2026-12-07", "2026-12-18", [A, B], [{ userId: "a", startDate: "2026-12-10", endDate: "2026-12-15" }], pattern);
  check("multi-day absence across a weekend: A = 10 - 4 = 6", r.byUser.a === 6 && r.byUser.b === 10 && r.total === 16, JSON.stringify(r.byUser));
  check("byDate counts the absent day as 1", r.byDate["2026-12-11"] === 1 && r.byDate["2026-12-09"] === 2, JSON.stringify(r.byDate));
}
{
  // Wed 9 to Fri 11 only.
  const r = availableOperativeDays("2026-12-09", "2026-12-11", [A], [], pattern);
  check("part-week range Wed-Fri = 3", r.total === 3, JSON.stringify(r));
  const sat = availableOperativeDays("2026-12-12", "2026-12-13", [A], [], pattern);
  check("weekend-only range = 0", sat.total === 0, JSON.stringify(sat));
}
{
  const r = availableOperativeDays("2026-12-07", "2026-12-11", [A, { userId: "c", activeFrom: "2026-12-10" }], [], pattern);
  check("operative joining Thu mid-range counts Thu+Fri only", r.byUser.c === 2 && r.total === 7, JSON.stringify(r.byUser));
}
{
  const r = availableOperativeDays("2026-12-07", "2026-12-11", [A], [{ userId: "b", startDate: "2026-12-07", endDate: "2026-12-11" }], pattern);
  check("someone else's absence doesn't reduce A", r.total === 5, JSON.stringify(r));
}
{
  const six = { ...pattern, workingWeekdays: [1, 2, 3, 4, 5, 6] };
  check("Saturday working when in the pattern", isWorkingDay("2026-12-12", six) && !isWorkingDay("2026-12-12", pattern), "");
}

// Runs and shifts
{
  const run = workingDaysFrom("2026-12-10", 3, pattern);
  check("3 working days from Thu 10 = Thu, Fri, Mon", JSON.stringify(run) === JSON.stringify(["2026-12-10", "2026-12-11", "2026-12-14"]), JSON.stringify(run));
  const xmas = workingDaysFrom("2026-12-24", 2, pattern);
  check("2 working days from Thu 24 skip Christmas, the weekend and Boxing Day", JSON.stringify(xmas) === JSON.stringify(["2026-12-24", "2026-12-29"]), JSON.stringify(xmas));
  const fromSat = workingDaysFrom("2026-12-12", 1, pattern);
  check("run starting on a Saturday starts Monday", fromSat[0] === "2026-12-14", JSON.stringify(fromSat));
}
check("shift Fri 11 by +1 working day = Mon 14", shiftByWorkingDays("2026-12-11", 1, pattern) === "2026-12-14", shiftByWorkingDays("2026-12-11", 1, pattern));
check("shift Mon 14 by -1 = Fri 11", shiftByWorkingDays("2026-12-14", -1, pattern) === "2026-12-11", shiftByWorkingDays("2026-12-14", -1, pattern));
check("shift Thu 24 by +1 = Tue 29", shiftByWorkingDays("2026-12-24", 1, pattern) === "2026-12-29", shiftByWorkingDays("2026-12-24", 1, pattern));
check("workingDaysBetween Thu 10 -> Tue 15 = 3", workingDaysBetween("2026-12-10", "2026-12-15", pattern) === 3, workingDaysBetween("2026-12-10", "2026-12-15", pattern));
check("workingDaysBetween backwards = -3", workingDaysBetween("2026-12-15", "2026-12-10", pattern) === -3, workingDaysBetween("2026-12-15", "2026-12-10", pattern));
check("nonWorkingReason: bank holiday named", nonWorkingReason("2026-12-25", pattern, "Christmas Day") === "Bank holiday (Christmas Day)", nonWorkingReason("2026-12-25", pattern, "Christmas Day"));
check("nonWorkingReason: weekend", nonWorkingReason("2026-12-12", pattern) === "Not a working day", nonWorkingReason("2026-12-12", pattern));
check("nonWorkingReason: working day -> null", nonWorkingReason("2026-12-14", pattern) === null, "");

// Phase 4A -- addWorkingDays (follow-up snooze and quote chasers).
check("addWorkingDays Fri 11 + 3 = Wed 16 (across the weekend)", addWorkingDays("2026-12-11", 3, pattern) === "2026-12-16", addWorkingDays("2026-12-11", 3, pattern));
check("addWorkingDays Mon 7 + 3 = Thu 10", addWorkingDays("2026-12-07", 3, pattern) === "2026-12-10", addWorkingDays("2026-12-07", 3, pattern));
check("addWorkingDays Sat 12 + 1 = Mon 14 (start not counted)", addWorkingDays("2026-12-12", 1, pattern) === "2026-12-14", addWorkingDays("2026-12-12", 1, pattern));
check("addWorkingDays Wed 23 + 3 skips Christmas, the weekend and Boxing Day = Wed 30", addWorkingDays("2026-12-23", 3, pattern) === "2026-12-30", addWorkingDays("2026-12-23", 3, pattern));
check("addWorkingDays Thu 24 + 1 = Tue 29 (bank holidays)", addWorkingDays("2026-12-24", 1, pattern) === "2026-12-29", addWorkingDays("2026-12-24", 1, pattern));
check("addWorkingDays bank holidays off: Thu 24 + 1 = Fri 25", addWorkingDays("2026-12-24", 1, { ...pattern, countBankHolidays: false }) === "2026-12-25", "");
check("addWorkingDays + 0 = unchanged (even on a Saturday)", addWorkingDays("2026-12-12", 0, pattern) === "2026-12-12", "");
check("addWorkingDays Wed 16 - 3 = Fri 11", addWorkingDays("2026-12-16", -3, pattern) === "2026-12-11", addWorkingDays("2026-12-16", -3, pattern));

// GOV.UK parsing
{
  const json = {
    "england-and-wales": { division: "england-and-wales", events: [
      { title: "Boxing Day", date: "2026-12-28", notes: "Substitute day", bunting: true },
      { title: "Christmas Day", date: "2026-12-25", notes: "", bunting: true },
      { title: "Bad", date: "2026-13-40" },
    ] },
    scotland: { division: "scotland", events: [{ title: "St Andrew's Day", date: "2026-11-30" }] },
  };
  const ev = parseGovUkBankHolidays(json);
  check("parse: England & Wales only, sorted, invalid dropped", ev.length === 2 && ev[0].date === "2026-12-25" && ev[1].title === "Boxing Day", JSON.stringify(ev));
  check("parse: junk input -> []", parseGovUkBankHolidays(null).length === 0 && parseGovUkBankHolidays("x").length === 0 && parseGovUkBankHolidays({}).length === 0, "");
}

if (failed) {
  console.log("\nSome checks FAILED.");
  process.exit(1);
}
console.log("\nAll crew-capacity checks passed.");
