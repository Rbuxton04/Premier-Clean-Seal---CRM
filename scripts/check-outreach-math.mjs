// Standalone proof of src/lib/outreach-math.ts (Phase 4B) -- the weekly
// outreach figures shown on the dashboard and in the Monday insight report:
// Monday-to-Sunday weeks, what counts as an email / call / conversation /
// visit booked / converted, and progress against optional targets.
// Run with: node --experimental-strip-types scripts/check-outreach-math.mjs
import { weekRange, weeklyOutreachStats, targetProgress, addDaysYmd, furthestStep, outreachFunnel, funnelByType, tenderStats } from "../src/lib/outreach-math.ts";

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

console.log("Funnel (cohort: first contacted in the period)");
const P = (id, over) => ({ id, type: "HOTEL", firstContact: "2026-10-01", stagesReached: ["CONTACTED"], wonDate: null, hadConversation: false, hadSiteVisit: false, quotes: [], estimatedAnnualValue: null, ...over });
const prospects = [
  P("a", {}),                                                                                   // contacted only
  P("b", { hadConversation: true }),                                                            // conversation (logged, never moved)
  P("c", { stagesReached: ["CONTACTED", "IN_CONVERSATION", "SITE_VISIT", "LOST"] }),           // visit, then lost
  P("d", { type: "FACILITIES_MANAGER", stagesReached: ["SITE_VISIT"], quotes: [{ sent: true, won: false, total: 4000 }] }), // quoted (quote sent)
  P("e", { type: "FACILITIES_MANAGER", stagesReached: ["WON"], wonDate: "2026-11-15", firstContact: "2026-10-01", quotes: [{ sent: true, won: true, total: 9000 }, { sent: true, won: false, total: 1000 }] }), // won 45 days
  P("f", { stagesReached: ["QUOTED", "WON"], wonDate: "2026-10-31", firstContact: "2026-10-16", estimatedAnnualValue: 6000 }), // won, no quote -> estimate; 15 days
  P("g", { quotes: [{ sent: true, won: true, total: 2500 }] }),                                 // won via quote, never marked won (no days)
  P("h", { firstContact: "2026-05-01", stagesReached: ["WON"], wonDate: "2026-06-01", quotes: [{ sent: true, won: true, total: 99999 }] }), // contacted BEFORE the period
  P("i", { firstContact: null, stagesReached: ["TO_CONTACT"] }),                                // never contacted
];
check("furthest: contacted 0, conversation 1, visit-then-lost 2, quote sent 3, won 4", JSON.stringify(["a", "b", "c", "d", "e"].map((id) => furthestStep(prospects.find((p) => p.id === id)))) === "[0,1,2,3,4]");
const fun = outreachFunnel(prospects, { from: "2026-09-01", to: "2026-12-17" });
// Hand count, cohort a-g (h before the period, i never contacted) = 7:
//   contacted 7; conversation b,c,d,e,f,g = 6; site visit c,d,e,f,g = 5; quoted d,e,f,g = 4; won e,f,g = 3.
//   value = 9000 (e) + 2500 (g) + 6000 estimate (f) = 17500, of which 6000 estimated.
//   days to won: e 45, f 15 -> 30.0 (g has no won date, h outside).
check("counts 7 / 6 / 5 / 4 / 3", JSON.stringify(fun.counts) === JSON.stringify({ contacted: 7, conversation: 6, siteVisit: 5, quoted: 4, won: 3 }), JSON.stringify(fun.counts));
check("step rates 85.7% / 83.3% / 80% / 75%", JSON.stringify(fun.stepRates) === JSON.stringify({ contacted: null, conversation: 85.7, siteVisit: 83.3, quoted: 80, won: 75 }), JSON.stringify(fun.stepRates));
check("overall 3 of 7 = 42.9%", fun.overallRate === 42.9, String(fun.overallRate));
check("value won GBP 17,500 (GBP 6,000 of it estimated)", fun.valueWon === 17500 && fun.valueWonEstimated === 6000, JSON.stringify(fun));
check("average days to won 30 (from 2 prospects)", fun.avgDaysToWon === 30 && fun.avgDaysToWonCount === 2, JSON.stringify(fun));
check("empty period -> zeros and null rates", (() => { const z = outreachFunnel(prospects, { from: "2027-01-01", to: "2027-01-31" }); return z.counts.contacted === 0 && z.overallRate === null && z.avgDaysToWon === null; })());
check("'all time' includes h", outreachFunnel(prospects, { from: null, to: "2026-12-17" }).counts.won === 4);
const byType = funnelByType(prospects, { from: "2026-09-01", to: "2026-12-17" });
check("by type: Hotel 5 contacted / 2 won, FM 2 / 1", byType.map((r) => `${r.type}:${r.funnel.counts.contacted}/${r.funnel.counts.won}`).join(",") === "HOTEL:5/2,FACILITIES_MANAGER:2/1", byType.map((r) => `${r.type}:${r.funnel.counts.contacted}/${r.funnel.counts.won}`).join(","));

console.log("Tenders");
const T = (over) => ({ submittedDate: "2026-11-01", dueDate: "2026-11-01", won: false, lost: false, wonValue: 0, ...over });
const ts = tenderStats([
  T({ won: true, wonValue: 30000 }),
  T({ won: true, wonValue: 12500.5 }),
  T({ lost: true }),
  T({}),                                                  // submitted, waiting
  T({ submittedDate: "2026-06-01" }),                     // submitted before the period
  T({ submittedDate: null, dueDate: "2026-12-01" }),      // missed
  T({ submittedDate: null, dueDate: "2026-12-30" }),      // not due yet -- not missed, outside range anyway
], { from: "2026-09-01", to: "2026-12-17" }, "2026-12-17");
check("submitted 4, won 2, lost 1, pending 1", ts.submitted === 4 && ts.won === 2 && ts.lost === 1 && ts.pending === 1, JSON.stringify(ts));
check("win rate = won / decided = 2 / 3 = 66.7%", ts.winRate === 66.7, String(ts.winRate));
check("value GBP 42,500.50", ts.value === 42500.5, String(ts.value));
check("missed 1 (deadline passed, never submitted)", ts.missed === 1, String(ts.missed));

if (failed) {
  console.log("\nSome checks FAILED");
  process.exit(1);
}
console.log("\nAll outreach maths checks passed");
