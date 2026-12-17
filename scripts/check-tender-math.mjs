// Standalone proof of src/lib/tender-math.ts (Phase 4B, section 4) -- tender
// countdowns, the 7-day and 2-day alerts (and that submitting stops them),
// the "Prepare tender" follow-up 5 working days before the deadline (real
// addWorkingDays from src/lib/crew-capacity.ts across a weekend and bank
// holidays), and the stage "Mark submitted" moves to.
// Run with: node --experimental-strip-types scripts/check-tender-math.mjs
import { tenderDaysLeft, tenderAlertLevel, tenderCountdown, tenderIsUrgent, tenderPrepDate, stageAfterSubmit, tenderPrepTitle } from "../src/lib/tender-math.ts";
import { addWorkingDays } from "../src/lib/crew-capacity.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const today = "2026-12-17"; // Thursday
console.log("Days left and alerts (today Thu 17 Dec 2026)");
check("due Thu 24 Dec -> 7 days left", tenderDaysLeft("2026-12-24", today) === 7);
check("8 days out -> no alert yet", tenderAlertLevel("2026-12-25", today, false) === null);
check("7 days out -> 7-day alert", tenderAlertLevel("2026-12-24", today, false) === "SEVEN_DAY");
check("3 days out -> still the 7-day alert", tenderAlertLevel("2026-12-20", today, false) === "SEVEN_DAY");
check("2 days out -> 2-day alert", tenderAlertLevel("2026-12-19", today, false) === "TWO_DAY");
check("due today -> 2-day alert", tenderAlertLevel(today, today, false) === "TWO_DAY");
check("yesterday -> overdue", tenderAlertLevel("2026-12-16", today, false) === "OVERDUE");
check("submitted -> no alert at 2 days", tenderAlertLevel("2026-12-19", today, true) === null);
check("submitted -> no alert even when past the date", tenderAlertLevel("2026-12-10", today, true) === null);
check("across a month end: 28 Feb -> 3 Mar 2027 = 3 days", tenderDaysLeft("2027-03-03", "2027-02-28") === 3);
check("across the clocks going forward (28 Mar 2027) still whole days", tenderDaysLeft("2027-03-30", "2027-03-27") === 3);

console.log("Countdown text and red");
check("'Due in 5 days'", tenderCountdown("2026-12-22", "12:00", today, false) === "Due in 5 days");
check("'Due tomorrow 12:00'", tenderCountdown("2026-12-18", "12:00", today, false) === "Due tomorrow 12:00");
check("'Due today 17:00'", tenderCountdown(today, "17:00", today, false) === "Due today 17:00");
check("'Overdue by 1 day'", tenderCountdown("2026-12-16", "12:00", today, false) === "Overdue by 1 day");
check("'Overdue by 3 days'", tenderCountdown("2026-12-14", "12:00", today, false) === "Overdue by 3 days");
check("submitted shows 'Submitted'", tenderCountdown("2026-12-14", "12:00", today, true) === "Submitted");
check("red under 2 days: tomorrow", tenderIsUrgent("2026-12-18", today, false) === true);
check("not red at exactly 2 days", tenderIsUrgent("2026-12-19", today, false) === false);
check("red when overdue", tenderIsUrgent("2026-12-01", today, false) === true);
check("never red once submitted", tenderIsUrgent("2026-12-01", today, true) === false);

console.log("Prepare-tender follow-up: 5 working days before");
const pattern = { workingWeekdays: [1, 2, 3, 4, 5], bankHolidays: ["2026-12-25", "2026-12-28", "2027-01-01"], countBankHolidays: true };
const awd = (d, n) => addWorkingDays(d, n, pattern);
// Due Fri 8 Jan 2027: back Thu 7, Wed 6, Tue 5, Mon 4 (4), [Sun 3, Sat 2, Fri 1 Jan BH skipped], Thu 31 Dec (5).
check("due Fri 8 Jan 2027 -> prep Thu 31 Dec (weekend and New Year's Day skipped)", tenderPrepDate("2027-01-08", "2026-12-17", awd) === "2026-12-31", tenderPrepDate("2027-01-08", "2026-12-17", awd));
// Due Mon 4 Jan: Thu 31 (1), Wed 30 (2), Tue 29 (3), [Mon 28 BH, Sun 27, Sat 26, Fri 25 BH], Thu 24 (4), Wed 23 (5).
check("due Mon 4 Jan 2027 -> prep Wed 23 Dec (Christmas and Boxing Day substitute skipped)", tenderPrepDate("2027-01-04", "2026-12-17", awd) === "2026-12-23", tenderPrepDate("2027-01-04", "2026-12-17", awd));
check("due Mon 21 Dec -> prep Mon 14 Dec is past, so today", tenderPrepDate("2026-12-21", "2026-12-17", awd) === "2026-12-17", tenderPrepDate("2026-12-21", "2026-12-17", awd));
check("due on a Saturday -> 5 working days back from it (Mon 11 Jan for Sat 16 Jan)", tenderPrepDate("2027-01-16", "2026-12-17", awd) === "2027-01-11", tenderPrepDate("2027-01-16", "2026-12-17", awd));
check("title", tenderPrepTitle("NHS-2027-014", "Leeds Teaching Hospitals") === "Prepare tender NHS-2027-014 for Leeds Teaching Hospitals");
check("title with no reference", tenderPrepTitle(null, "Acme FM") === "Prepare tender (no ref) for Acme FM");

console.log("Mark submitted -> stage");
check("New -> Quoted", stageAfterSubmit("NEW", "QUOTED") === "QUOTED");
check("Site visit booked -> Waiting for decision when picked", stageAfterSubmit("SITE_VISIT_BOOKED", "WAITING_DECISION") === "WAITING_DECISION");
check("Quoted -> Waiting for decision moves forward", stageAfterSubmit("QUOTED", "WAITING_DECISION") === "WAITING_DECISION");
check("Waiting for decision + 'Quoted' -> stays (never backwards)", stageAfterSubmit("WAITING_DECISION", "QUOTED") === "WAITING_DECISION");
check("Accepted stays accepted", stageAfterSubmit("ACCEPTED", "QUOTED") === "ACCEPTED");

if (failed) {
  console.log("\nSome checks FAILED");
  process.exit(1);
}
console.log("\nAll tender checks passed");
