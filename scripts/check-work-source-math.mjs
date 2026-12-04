// Standalone proof of src/lib/work-source-math.ts (Phase 4A, section 6) --
// the "Where work comes from" figures checked against a hand calculation:
// per source and per partner (enquiries, quotes sent, won, win rate,
// approved value, completed value, average job value), totals, unknown
// share, lost reasons (count and value), the follow-up indication, and the
// period presets.
// Run with: node --experimental-strip-types scripts/check-work-source-math.mjs
import { statsFor, groupStats, lostReasonBreakdown, followUpEffect, workPeriodRange, unknownShare, isSent, isWon } from "../src/lib/work-source-math.ts";

let failed = false;
function check(label, condition, detail = "") {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const q = (id, status, total, extra = {}) => ({ id, status, total, deleted: false, lostReason: null, hadFollowUpCall: false, job: null, ...extra });
const d = (s) => new Date(`${s}T10:00:00Z`);

// Fixture -- 8 enquiries.
// Source "web": E1 (approved 1200, job COMPLETED 1000, call), E2 (rejected 500 PRICE, call), E3 (draft 300 -> not sent)
// Source "partner-src": E4 partner P1 (approved 2400, job COMPLETED 2400), E5 partner P1 (sent 800, no reply), E6 partner P2 (approved 600, job BOOKED, call)
// Unknown: E7 (rejected 450 no reason; deleted quote 9999), E8 (job CANCELLED from approved 700 -> not won; rejected 200 WENT_ELSEWHERE, call)
const E = [
  { id: "E1", createdAt: d("2026-03-01"), sourceKey: "web", partnerKey: null, quotes: [q("Q1", "APPROVED", 1200, { job: { status: "COMPLETED", price: 1000 }, hadFollowUpCall: true })] },
  { id: "E2", createdAt: d("2026-04-01"), sourceKey: "web", partnerKey: null, quotes: [q("Q2", "REJECTED", 500, { lostReason: "PRICE", hadFollowUpCall: true })] },
  { id: "E3", createdAt: d("2026-05-01"), sourceKey: "web", partnerKey: null, quotes: [q("Q3", "DRAFT", 300)] },
  { id: "E4", createdAt: d("2026-06-01"), sourceKey: "partner-src", partnerKey: "P1", quotes: [q("Q4", "APPROVED", 2400, { job: { status: "COMPLETED", price: 2400 } })] },
  { id: "E5", createdAt: d("2026-07-01"), sourceKey: "partner-src", partnerKey: "P1", quotes: [q("Q5", "SENT", 800)] },
  { id: "E6", createdAt: d("2026-08-01"), sourceKey: "partner-src", partnerKey: "P2", quotes: [q("Q6", "APPROVED", 600, { job: { status: "BOOKED", price: 600 }, hadFollowUpCall: true })] },
  { id: "E7", createdAt: d("2026-09-01"), sourceKey: null, partnerKey: null, quotes: [q("Q7", "REJECTED", 450), q("Q7x", "APPROVED", 9999, { deleted: true })] },
  { id: "E8", createdAt: d("2026-10-01"), sourceKey: null, partnerKey: null, quotes: [q("Q8", "APPROVED", 700, { job: { status: "CANCELLED", price: 700 } }), q("Q8b", "REJECTED", 200, { lostReason: "WENT_ELSEWHERE", hadFollowUpCall: true })] },
];

// Hand calculation:
// web: 3 enquiries; sent Q1,Q2 = 2; won Q1 = 1; 50%; approved 1200; jobsWon 1; completed 1 / 1000; avg 1000.
// partner-src: 3 enq; sent Q4,Q5,Q6 = 3; won Q4,Q6 = 2; 66.7%; approved 3000; jobsWon 2; completed 1 / 2400; avg 2400.
// unknown: 2 enq; sent Q7,Q8,Q8b = 3 (Q7x deleted); won 0 -- Q8 is APPROVED so counts as won! (approved = won even if job cancelled)
//   -> isWon(Q8): status APPROVED -> true. So won 1, approved 700, jobsWon 0 (cancelled), completed 0, avg null, 33.3%.
const bySource = groupStats(E, (e) => e.sourceKey);
const get = (k) => bySource.find((g) => g.key === k)?.stats;
const web = get("web"), ps = get("partner-src"), unk = get(null);
check("web: 3 enq, 2 sent, 1 won, 50%", web.enquiries === 3 && web.quotesSent === 2 && web.quotesWon === 1 && web.winRate === 50, JSON.stringify(web));
check("web: approved 1200, completed 1 job 1000, avg 1000", web.approvedValue === 1200 && web.completedJobs === 1 && web.completedValue === 1000 && web.avgJobValue === 1000, JSON.stringify(web));
check("partner source: 3 enq, 3 sent, 2 won, 66.7%", ps.enquiries === 3 && ps.quotesSent === 3 && ps.quotesWon === 2 && ps.winRate === 66.7, JSON.stringify(ps));
check("partner source: approved 3000, 2 jobs won, completed 2400, avg 2400", ps.approvedValue === 3000 && ps.jobsWon === 2 && ps.completedValue === 2400 && ps.avgJobValue === 2400, JSON.stringify(ps));
check("unknown: deleted quote ignored, 3 sent, 1 won (approved, job later cancelled), 33.3%", unk.quotesSent === 3 && unk.quotesWon === 1 && unk.winRate === 33.3 && unk.approvedValue === 700, JSON.stringify(unk));
check("unknown: cancelled job is not a job won and has no completed value", unk.jobsWon === 0 && unk.completedValue === 0 && unk.avgJobValue === null, JSON.stringify(unk));
check("draft is not sent; deleted is not sent", !isSent(E[2].quotes[0]) && !isSent(E[6].quotes[1]));
check("won = approved, or a live job", isWon(E[0].quotes[0]) && !isWon(E[4].quotes[0]) && isWon(E[5].quotes[0]));
check("sorted by completed value: partner source, web, unknown", bySource.map((g) => g.key).join(",") === "partner-src,web,", bySource.map((g) => g.key).join(","));

// Totals = everything together (not the sum of rounded rates)
const all = statsFor(E);
check("totals: 8 enq, 8 sent, 4 won, 50%", all.enquiries === 8 && all.quotesSent === 8 && all.quotesWon === 4 && all.winRate === 50, JSON.stringify(all));
check("totals: approved 4900, completed 3400 over 2 jobs, avg 1700", all.approvedValue === 4900 && all.completedValue === 3400 && all.completedJobs === 2 && all.avgJobValue === 1700, JSON.stringify(all));
const u = unknownShare(bySource);
check("unknown share: 2 of 8 = 25%", u.unknown === 2 && u.total === 8 && u.percent === 25, JSON.stringify(u));

// By partner (only partner-referred enquiries)
const byPartner = groupStats(E.filter((e) => e.partnerKey), (e) => e.partnerKey);
const p1 = byPartner.find((g) => g.key === "P1").stats, p2 = byPartner.find((g) => g.key === "P2").stats;
check("P1: 2 enq, 2 sent, 1 won, 50%, approved 2400, completed 2400", p1.enquiries === 2 && p1.quotesSent === 2 && p1.quotesWon === 1 && p1.winRate === 50 && p1.approvedValue === 2400 && p1.completedValue === 2400, JSON.stringify(p1));
check("P2: 1 enq, 1 sent, 1 won, 100%, approved 600, nothing completed yet", p2.enquiries === 1 && p2.winRate === 100 && p2.approvedValue === 600 && p2.completedValue === 0 && p2.avgJobValue === null, JSON.stringify(p2));

// Lost reasons: Q2 PRICE 500, Q7 not recorded 450, Q8b WENT_ELSEWHERE 200
const allQuotes = E.flatMap((e) => e.quotes);
const lost = lostReasonBreakdown(allQuotes);
check("lost reasons: 3 rows, 1 each", lost.length === 3 && lost.every((r) => r.count === 1), JSON.stringify(lost));
check("lost reasons: values 500 / 450 / 200, biggest first on a tie", lost[0].reason === "PRICE" && lost[0].value === 500 && lost[1].reason === "NOT_RECORDED" && lost[1].value === 450 && lost[2].reason === "WENT_ELSEWHERE" && lost[2].value === 200, JSON.stringify(lost));
const lost2 = lostReasonBreakdown([q("a", "REJECTED", 100, { lostReason: "PRICE" }), q("b", "REJECTED", 50.55, { lostReason: "PRICE" }), q("c", "REJECTED", 10, { lostReason: "TIMING", deleted: true })]);
check("lost reasons: counts add up, pennies kept, deleted ignored", lost2.length === 1 && lost2[0].count === 2 && lost2[0].value === 150.55, JSON.stringify(lost2));

// Follow-up indication: with call Q1(won) Q2(lost) Q6(won) Q8b(lost) = 2/4 = 50%; without: Q4(won) Q5 Q7 Q8(won) = 2/4 = 50%
const fx = followUpEffect(allQuotes);
check("with a logged call: 4 sent, 2 won, 50%", fx.withCall.sent === 4 && fx.withCall.won === 2 && fx.withCall.winRate === 50, JSON.stringify(fx.withCall));
check("without: 4 sent, 2 won, 50% (draft and deleted ignored)", fx.withoutCall.sent === 4 && fx.withoutCall.won === 2 && fx.withoutCall.winRate === 50, JSON.stringify(fx.withoutCall));
check("no quotes -> no rates", followUpEffect([]).withCall.winRate === null);

// Periods (today Fri 4 Dec 2026)
const t = "2026-12-04";
check("90 days back includes today: from 6 Sep", workPeriodRange("90d", t).from === "2026-09-06", workPeriodRange("90d", t).from);
check("6 months: from 4 Jun", workPeriodRange("6m", t).from === "2026-06-04");
check("12 months: from 4 Dec 2025", workPeriodRange("12m", t).from === "2025-12-04");
check("this year: from 1 Jan", workPeriodRange("ytd", t).from === "2026-01-01");
check("all time: no start", workPeriodRange("all", t).from === null && workPeriodRange("all", t).to === t);
check("6 months from 31 Aug clamps to 28 Feb", workPeriodRange("6m", "2026-08-31").from === "2026-02-28", workPeriodRange("6m", "2026-08-31").from);

if (failed) {
  console.log("\nSome work-source checks FAILED.");
  process.exit(1);
}
console.log("\nAll work-source checks passed.");
