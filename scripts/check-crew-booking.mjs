// Standalone proof of src/lib/crew-booking.ts (Phase 3, section 2) -- how
// bookings drive Job.scheduledStart/End and the lead, day numbering, booked
// man-days, warnings, whole-job shifts, "same crew every day", duplicate
// detection, and UK wall-clock <-> UTC across GMT/BST.
// Run with: node --experimental-strip-types scripts/check-crew-booking.mjs
import {
  planScheduleFromBookings, dayNumbers, bookedManDays, bookingWarnings, planShift, planSameCrew,
  isDuplicateBooking, ukWallTimeToDate, dateToUkWallTime, initials,
} from "../src/lib/crew-booking.ts";
import { nonWorkingReason, shiftByWorkingDays } from "../src/lib/crew-capacity.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

// --- UK time --------------------------------------------------------------
check("winter 09:00 UK = 09:00Z", ukWallTimeToDate("2026-12-10", "09:00").toISOString() === "2026-12-10T09:00:00.000Z", ukWallTimeToDate("2026-12-10", "09:00").toISOString());
check("summer 09:00 UK = 08:00Z", ukWallTimeToDate("2026-07-10", "09:00").toISOString() === "2026-07-10T08:00:00.000Z", ukWallTimeToDate("2026-07-10", "09:00").toISOString());
{
  const w = dateToUkWallTime(new Date("2026-08-25T09:00:00Z"));
  check("09:00Z in August is 10:00 UK, same date", w.date === "2026-08-25" && w.time === "10:00", JSON.stringify(w));
  const late = dateToUkWallTime(new Date("2026-07-10T23:30:00Z"));
  check("23:30Z in July is 00:30 next day UK", late.date === "2026-07-11" && late.time === "00:30", JSON.stringify(late));
}

// --- schedule from bookings -----------------------------------------------
const none = { scheduledStart: null, scheduledEnd: null, leadUserId: null };
{
  const p = planScheduleFromBookings([], { ...none, leadUserId: "a" });
  check("no bookings -> unscheduled, lead untouched", p.scheduledStart === null && p.scheduledEnd === null && p.leadUserId === "a", JSON.stringify(p));
}
{
  const b = [
    { jobId: "j", date: "2026-12-15", userId: "b", startTime: null, endTime: "16:30", createdAt: new Date(2) },
    { jobId: "j", date: "2026-12-14", userId: "a", startTime: "08:00", endTime: null, createdAt: new Date(1) },
    { jobId: "j", date: "2026-12-14", userId: "b", startTime: "07:30", endTime: null, createdAt: new Date(3) },
  ];
  const p = planScheduleFromBookings(b, none);
  check("start = earliest date at earliest start time", p.scheduledStart.toISOString() === "2026-12-14T07:30:00.000Z", p.scheduledStart?.toISOString());
  check("end = latest date at its end time", p.scheduledEnd.toISOString() === "2026-12-15T16:30:00.000Z", p.scheduledEnd?.toISOString());
  check("lead defaults to the first operative booked", p.leadUserId === "a", p.leadUserId);
  const kept = planScheduleFromBookings(b, { ...none, leadUserId: "b" });
  check("chosen lead kept while still booked", kept.leadUserId === "b", kept.leadUserId);
  const gone = planScheduleFromBookings(b, { ...none, leadUserId: "z" });
  check("lead no longer booked -> first operative", gone.leadUserId === "a", gone.leadUserId);
}
{
  const p = planScheduleFromBookings([{ jobId: "j", date: "2026-12-14", userId: null }], none);
  check("TBC only: 09:00 default, end +2h, no lead", p.scheduledStart.toISOString() === "2026-12-14T09:00:00.000Z" && p.scheduledEnd.toISOString() === "2026-12-14T11:00:00.000Z" && p.leadUserId === null, JSON.stringify(p));
  const keep = planScheduleFromBookings([{ jobId: "j", date: "2026-12-16", userId: "a" }], { scheduledStart: new Date("2026-12-14T10:15:00Z"), scheduledEnd: new Date("2026-12-14T14:00:00Z"), leadUserId: null });
  check("no times: keep the job's existing time of day on the new date", keep.scheduledStart.toISOString() === "2026-12-16T10:15:00.000Z" && keep.scheduledEnd.toISOString() === "2026-12-16T14:00:00.000Z", JSON.stringify(keep));
  const summer = planScheduleFromBookings([{ jobId: "j", date: "2026-08-25", userId: "a", startTime: "10:00", endTime: "12:00" }], none);
  check("backfilled summer job round-trips to the same instant", summer.scheduledStart.toISOString() === "2026-08-25T09:00:00.000Z" && summer.scheduledEnd.toISOString() === "2026-08-25T11:00:00.000Z", JSON.stringify(summer));
}

// --- numbering / totals ---------------------------------------------------
{
  const b = [
    { jobId: "j", date: "2026-12-10", userId: "a" }, { jobId: "j", date: "2026-12-10", userId: "b" },
    { jobId: "j", date: "2026-12-11", userId: "a" }, { jobId: "j", date: "2026-12-11", userId: "b" },
    { jobId: "j", date: "2026-12-14", userId: "a" }, { jobId: "j", date: "2026-12-14", userId: null },
  ];
  const n = dayNumbers(b);
  check("Day 2 of 3 / Day 3 of 3", n["2026-12-11"].day === 2 && n["2026-12-14"].day === 3 && n["2026-12-14"].of === 3, JSON.stringify(n));
  const t = bookedManDays(b);
  check("2 operatives x 3 days with one TBC = 5 named + 1 TBC = 6", t.named === 5 && t.tbc === 1 && t.total === 6 && t.days === 3 && t.operatives === 2, JSON.stringify(t));
}

// --- warnings ---------------------------------------------------------------
{
  const pattern = { workingWeekdays: [1, 2, 3, 4, 5], bankHolidays: ["2026-12-25"], countBankHolidays: true };
  const titles = { "2026-12-25": "Christmas Day" };
  const ctx = {
    nonWorkingReason: (d) => nonWorkingReason(d, pattern, titles[d]),
    absences: [{ userId: "a", startDate: "2026-12-14", endDate: "2026-12-18", kind: "HOLIDAY" }],
    otherBookings: [{ jobId: "other", jobNumber: "#J-0042", date: "2026-12-10", userId: "b" }],
    userNames: { a: "Alex", b: "Billie" },
  };
  check("absent operative warned", bookingWarnings({ jobId: "j", date: "2026-12-15", userId: "a" }, ctx).includes("Alex is off (holiday)"), JSON.stringify(bookingWarnings({ jobId: "j", date: "2026-12-15", userId: "a" }, ctx)));
  check("double-booked operative warned", bookingWarnings({ jobId: "j", date: "2026-12-10", userId: "b" }, ctx).includes("Billie is already booked on #J-0042"), JSON.stringify(bookingWarnings({ jobId: "j", date: "2026-12-10", userId: "b" }, ctx)));
  check("same job isn't a clash", bookingWarnings({ jobId: "other", date: "2026-12-10", userId: "b" }, ctx).length === 0, "");
  check("bank holiday warned (even for TBC)", bookingWarnings({ jobId: "j", date: "2026-12-25", userId: null }, ctx)[0] === "Bank holiday (Christmas Day)", JSON.stringify(bookingWarnings({ jobId: "j", date: "2026-12-25", userId: null }, ctx)));
  check("weekend warned", bookingWarnings({ jobId: "j", date: "2026-12-12", userId: "b" }, ctx)[0] === "Not a working day", "");
  check("clean day -> no warnings", bookingWarnings({ jobId: "j", date: "2026-12-11", userId: "a" }, ctx).length === 0, "");
}

// --- shifts / same crew / duplicates ----------------------------------------
{
  const pattern = { workingWeekdays: [1, 2, 3, 4, 5], bankHolidays: [], countBankHolidays: true };
  const shift = (d, n) => shiftByWorkingDays(d, n, pattern);
  const b = [{ jobId: "j", date: "2026-12-10", userId: "a" }, { jobId: "j", date: "2026-12-11", userId: "a" }, { jobId: "j", date: "2026-12-14", userId: "a" }];
  const s = planShift(b, 1, shift);
  check("whole job +1 working day: Thu,Fri,Mon -> Fri,Mon,Tue", JSON.stringify(s.map((x) => x.to)) === JSON.stringify(["2026-12-11", "2026-12-14", "2026-12-15"]), JSON.stringify(s));
}
{
  const b = [
    { id: "1", jobId: "j", date: "2026-12-10", userId: "a" }, { id: "2", jobId: "j", date: "2026-12-10", userId: null },
    { id: "3", jobId: "j", date: "2026-12-11", userId: "c" },
  ];
  const p = planSameCrew(b, ["a", "b"]);
  check("same crew: drops TBC and non-crew, adds missing", JSON.stringify(p.removeIds.sort()) === JSON.stringify(["2", "3"]) && p.add.length === 3, JSON.stringify(p));
  const empty = planSameCrew(b, []);
  check("empty crew keeps one TBC per day", empty.add.length === 1 && empty.add[0].date === "2026-12-11" && empty.removeIds.includes("1") && !empty.removeIds.includes("2"), JSON.stringify(empty));
}
{
  const existing = [{ jobId: "j", date: "2026-12-10", userId: "a" }, { jobId: "j", date: "2026-12-10", userId: null }];
  check("duplicate operative same job+date detected", isDuplicateBooking(existing, { jobId: "j", date: "2026-12-10", userId: "a" }), "");
  check("another TBC slot is never a duplicate", !isDuplicateBooking(existing, { jobId: "j", date: "2026-12-10", userId: null }), "");
  check("same operative other date fine", !isDuplicateBooking(existing, { jobId: "j", date: "2026-12-11", userId: "a" }), "");
}
check("initials", initials("Roman Buxton") === "RB" && initials("Jo") === "JO" && initials("  ") === "?", initials("Roman Buxton"));

if (failed) {
  console.log("\nSome checks FAILED.");
  process.exit(1);
}
console.log("\nAll crew-booking checks passed.");
