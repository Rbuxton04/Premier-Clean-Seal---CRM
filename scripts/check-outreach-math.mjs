// Standalone proof of src/lib/outreach-math.ts (Phase 4B) -- the weekly
// outreach figures shown on the dashboard and in the Monday insight report:
// Monday-to-Sunday weeks, what counts as an email / call / conversation /
// visit booked / converted, and progress against optional targets.
// Run with: node --experimental-strip-types scripts/check-outreach-math.mjs
import { weekRange, weeklyOutreachStats, targetProgress, addDaysYmd } from "../src/lib/outreach-math.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log("Weeks (Monday to Sunday)");
check("Thu 17 Dec 2026 -> Mon 14 to Sun 20 Dec", eq(weekRange("2026-12-17"), { start: "2026-12-14", end: "2026-12-20" }), JSON.stringify(weekRange("2026-12-17")));
check("a Monday is the start of its own week", weekRange("2026-12-14").start === "2026-12-14");
check("a Sunday belongs to the week before it", eq(weekRange("2026-12-20"), { start: "2026-12-14", end: "2026-12-20" }), JSON.stringify(weekRange("2026-12-20")));
check("Monday report: last week from Mon 21 Dec = 14-20 Dec", eq(weekRange("2026-12-21", -1), { start: "2026-12-14", end: "2026-12-20" }), JSON.stringify(weekRange("2026-12-21", -1)));
check("across the year end: Fri 1 Jan 2027 -> Mon 28 Dec to Sun 3 Jan", eq(weekRange("2027-01-01"), { start: "2026-12-28", end: "2027-01-03" }), JSON.stringify(weekRange("2027-01-01")));
check("addDaysYmd across a month end", addDaysYmd("2026-02-27", 2) === "2026-03-01");

console.log("Counting");
const A = (prospectId, kind, date, extra = {}) => ({ prospectId, kind, outcome: null, toStage: null, date, ...extra });
const acts = [
  A("p1", "EMAIL_SENT", "2026-12-14"),
  A("p2", "EMAIL_SENT", "2026-12-15"),
  A("p3", "EMAIL_SENT", "2026-12-13"), // Sunday before -- not this week
  A("p1", "CALL", "2026-12-15", { outcome: "NO_ANSWER" }),
  A("p1", "VOICEMAIL", "2026-12-16", { outcome: "VOICEMAIL" }),
  A("p1", "CALL", "2026-12-17", { outcome: "BOOKED_VISIT" }),
  A("p1", "STAGE_CHANGE", "2026-12-17", { toStage: "SITE_VISIT" }),
  A("p2", "CALL", "2026-12-16", { outcome: "SPOKE" }),
  A("p2", "CALL", "2026-12-17", { outcome: "NOT_INTERESTED" }),
  A("p2", "MEETING", "2026-12-18"),
  A("p2", "STAGE_CHANGE", "2026-12-18", { toStage: "SITE_VISIT" }),
  A("p2", "STAGE_CHANGE", "2026-12-19", { toStage: "QUOTED" }),
  A("p2", "STAGE_CHANGE", "2026-12-19", { toStage: "SITE_VISIT" }), // same prospect again -- still one visit
  A("p4", "NOTE", "2026-12-16"),
  A("p5", "CALL", "2026-12-21", { outcome: "SPOKE" }), // next Monday -- not this week
];
const enq = [
  { prospectId: "p1", date: "2026-12-17" },
  { prospectId: "p1", date: "2026-12-18" }, // a second enquiry from the same prospect -- one conversion
  { prospectId: "p9", date: "2026-12-10" }, // the week before
];
const range = weekRange("2026-12-17");
const s = weeklyOutreachStats(acts, enq, range, 4);
// Hand count, 14-20 Dec: emails p1,p2 = 2; calls = NO_ANSWER + VOICEMAIL + BOOKED_VISIT + SPOKE + NOT_INTERESTED = 5;
// conversations = BOOKED_VISIT + SPOKE + NOT_INTERESTED + the meeting = 4; visits = p1, p2 = 2; converted = p1 = 1.
check("emails = 2 (the Sunday before is left out)", s.emails === 2, String(s.emails));
check("calls = 5 (every dial, voicemail included)", s.calls === 5, String(s.calls));
check("conversations = 4 (no answer / voicemail don't count; a meeting does)", s.conversations === 4, String(s.conversations));
check("visits booked = 2 distinct prospects moved to Site visit", s.visits === 2, String(s.visits));
check("converted = 1 (two enquiries from one prospect count once)", s.converted === 1, String(s.converted));
check("overdue follow-ups passed through", s.overdueFollowUps === 4, String(s.overdueFollowUps));
check("notes count for nothing", eq(weeklyOutreachStats([A("p4", "NOTE", "2026-12-16")], [], range, 0), { emails: 0, calls: 0, conversations: 0, visits: 0, converted: 0, overdueFollowUps: 0 }));

console.log("Targets");
const prog = targetProgress(s, { emails: 20, calls: 5, conversations: null, visits: 1, converted: null });
const by = Object.fromEntries(prog.map((p) => [p.key, p]));
check("emails 2 of 20 -> 10%, not met", by.emails.pct === 10 && by.emails.met === false, JSON.stringify(by.emails));
check("calls 5 of 5 -> met", by.calls.pct === 100 && by.calls.met === true, JSON.stringify(by.calls));
check("visits 2 of 1 -> bar capped at 100, met", by.visits.pct === 100 && by.visits.met === true, JSON.stringify(by.visits));
check("no target -> no bar, never 'met'", by.conversations.pct === null && by.conversations.met === false, JSON.stringify(by.conversations));
check("five figures in a fixed order", eq(prog.map((p) => p.key), ["emails", "calls", "conversations", "visits", "converted"]));

if (failed) {
  console.log("\nSome checks FAILED");
  process.exit(1);
}
console.log("\nAll outreach maths checks passed");
