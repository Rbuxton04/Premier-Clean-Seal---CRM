// Standalone proof of src/lib/quote-follow-up-math.ts (Phase 4A, section 4)
// -- which quote follow-up step runs today, every stop rule, one action per
// quote per day, email-only blocks (no email / unsubscribed), the manual
// "Send follow-up now" step, the call reminder title, and templates. Dates
// in working days come from addWorkingDays (crew-capacity.ts), checked here
// across a weekend and a bank holiday.
// Run with: node --experimental-strip-types scripts/check-quote-follow-ups.mjs
import {
  defaultQuoteFollowUpSteps, normaliseQuoteFollowUpSteps, quoteStopReason, emailBlockReason, planQuoteFollowUps,
  nextQuoteFollowUpStep, manualQuoteFollowUpStep, viewedPhrase, callFollowUpTitle, renderQuoteTemplate, isAwaitingReply,
} from "../src/lib/quote-follow-up-math.ts";
import { addWorkingDays } from "../src/lib/crew-capacity.ts";

let failed = false;
function check(label, condition, detail = "") {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const pattern = { workingWeekdays: [1, 2, 3, 4, 5], bankHolidays: ["2026-12-25", "2026-12-28"], countBankHolidays: true };
const allOn = defaultQuoteFollowUpSteps().map((s) => ({ ...s, enabled: true }));
const defaults = defaultQuoteFollowUpSteps();

// Working-day schedule from a Friday send, and across Christmas
const due = (sent, steps) => Object.fromEntries(steps.map((s) => [s.step, addWorkingDays(sent, s.offsetDays, pattern)]));
const fri = due("2026-12-04", allOn);
check("sent Fri 4 Dec: +3 wd = Wed 9 Dec", fri[1] === "2026-12-09", fri[1]);
check("sent Fri 4 Dec: +7 wd = Tue 15 Dec", fri[2] === "2026-12-15", fri[2]);
check("sent Fri 4 Dec: +14 wd = Thu 24 Dec", fri[3] === "2026-12-24", fri[3]);
const xmas = due("2026-12-23", allOn);
check("sent Wed 23 Dec: +3 wd skips 25th, weekend and 28th -> Wed 30 Dec", xmas[1] === "2026-12-30", xmas[1]);

const base = { status: "SENT", deleted: false, expired: false, enquiryRejected: false, sentDate: "2026-12-04", snoozedUntil: null, hasEmail: true, unsubscribed: false, ranSteps: [], ranToday: false };

// Defaults
check("defaults: call on at +3, emails off at +7 / +14", defaults[0].kind === "CALL" && defaults[0].enabled && defaults[0].offsetDays === 3 && !defaults[1].enabled && defaults[1].offsetDays === 7 && !defaults[2].enabled && defaults[2].offsetDays === 14);
check("step 3 template mentions the expiry", defaults[2].subject.includes("{expiry}") || defaults[2].body.includes("{expiry}"));
const norm = normaliseQuoteFollowUpSteps([{ step: 2, enabled: true, offsetDays: 99, subject: "", body: "Hi" }]);
check("normalise: fills missing steps, rejects a bad offset, keeps a good field", norm.length === 3 && norm[1].enabled === true && norm[1].offsetDays === 7 && norm[1].body === "Hi" && norm[1].subject === defaults[1].subject, JSON.stringify(norm[1]));
check("normalise: garbage -> defaults", JSON.stringify(normaliseQuoteFollowUpSteps("x")) === JSON.stringify(defaults));

// Timing
check("before +3: nothing", nextQuoteFollowUpStep(base, defaults, fri, "2026-12-08") === null);
check("on +3: the call step", nextQuoteFollowUpStep(base, defaults, fri, "2026-12-09")?.step === 1);
check("emails off by default: nothing after the call", nextQuoteFollowUpStep({ ...base, ranSteps: [1] }, defaults, fri, "2026-12-24") === null);
check("emails on: step 2 at +7", nextQuoteFollowUpStep({ ...base, ranSteps: [1] }, allOn, fri, "2026-12-15")?.step === 2);
check("emails on: step 3 at +14", nextQuoteFollowUpStep({ ...base, ranSteps: [1, 2] }, allOn, fri, "2026-12-24")?.step === 3);
check("all three ran: nothing", nextQuoteFollowUpStep({ ...base, ranSteps: [1, 2, 3] }, allOn, fri, "2027-01-30") === null);
check("missed days, several due: earliest first (the call)", nextQuoteFollowUpStep(base, allOn, fri, "2026-12-24")?.step === 1);
check("one action per quote per day", nextQuoteFollowUpStep({ ...base, ranToday: true, ranSteps: [1] }, allOn, fri, "2026-12-24") === null);
check("step 1 switched off: step 2 still runs on its own day", nextQuoteFollowUpStep(base, allOn.map((s) => (s.step === 1 ? { ...s, enabled: false } : s)), fri, "2026-12-15")?.step === 2);

// Stop rules
const stops = [
  ["APPROVED", { status: "APPROVED" }],
  ["REJECTED", { status: "REJECTED" }],
  ["EXPIRED (status)", { status: "EXPIRED" }],
  ["EXPIRED (date passed)", { expired: true }],
  ["deleted", { deleted: true }],
  ["enquiry rejected", { enquiryRejected: true }],
  ["draft / never sent", { status: "DRAFT", sentDate: null }],
  ["snoozed until a later date", { snoozedUntil: "2026-12-20" }],
];
for (const [label, patch] of stops) check(`stops when ${label}`, nextQuoteFollowUpStep({ ...base, ...patch }, allOn, fri, "2026-12-09") === null);
check("snooze ending today no longer stops", nextQuoteFollowUpStep({ ...base, snoozedUntil: "2026-12-09" }, allOn, fri, "2026-12-09")?.step === 1);
check("stop reason order: deleted beats approved", quoteStopReason({ ...base, deleted: true, status: "APPROVED" }, "2026-12-09") === "DELETED");
check("VIEWED quotes still follow up", nextQuoteFollowUpStep({ ...base, status: "VIEWED" }, allOn, fri, "2026-12-09")?.step === 1);

// Email-only blocks
check("no email: blocks emails", emailBlockReason({ hasEmail: false, unsubscribed: false }) === "NO_EMAIL");
check("unsubscribed: blocks emails", emailBlockReason({ hasEmail: true, unsubscribed: true }) === "UNSUBSCRIBED");
check("no email: the call step still runs", nextQuoteFollowUpStep({ ...base, hasEmail: false }, allOn, fri, "2026-12-09")?.step === 1);
check("unsubscribed: email steps skipped", nextQuoteFollowUpStep({ ...base, unsubscribed: true, ranSteps: [1] }, allOn, fri, "2026-12-24") === null);
const plan = planQuoteFollowUps({ ...base, unsubscribed: true, ranSteps: [1] }, allOn, fri, "2026-12-15");
check("plan shows DONE / BLOCKED / BLOCKED", plan.map((p) => p.state).join(",") === "DONE,BLOCKED,BLOCKED" && plan[1].blockReason === "UNSUBSCRIBED", plan.map((p) => p.state).join(","));
const plan2 = planQuoteFollowUps(base, defaults, fri, "2026-12-09");
check("plan shows DUE / OFF / OFF with dates", plan2.map((p) => p.state).join(",") === "DUE,OFF,OFF" && plan2[2].dueDate === "2026-12-24", plan2.map((p) => p.state).join(","));

// Manual "Send follow-up now"
check("manual: next unrun step ignoring date", manualQuoteFollowUpStep(base, defaults)?.step === 1);
check("manual: ignores snooze and one-a-day", manualQuoteFollowUpStep({ ...base, snoozedUntil: "2027-01-01", ranToday: true, ranSteps: [1] }, defaults)?.step === 2);
check("manual: offers a switched-off step", manualQuoteFollowUpStep({ ...base, ranSteps: [1] }, defaults)?.enabled === false);
check("manual: never on an approved quote", manualQuoteFollowUpStep({ ...base, status: "APPROVED" }, defaults) === null);
check("manual: never on a draft", manualQuoteFollowUpStep({ ...base, status: "DRAFT", sentDate: null }, defaults) === null);
check("manual: skips emails for an unsubscribed customer", manualQuoteFollowUpStep({ ...base, unsubscribed: true, ranSteps: [1] }, defaults) === null);

// Titles and templates
check("viewed phrases", viewedPhrase(null, "2026-12-09") === "not opened yet" && viewedPhrase("2026-12-09", "2026-12-09") === "viewed today" && viewedPhrase("2026-12-08", "2026-12-09") === "viewed yesterday" && viewedPhrase("2026-12-05", "2026-12-09") === "viewed 4 days ago");
const t = callFollowUpTitle("Sarah Whitfield", "#Q-0001", "£208.50", "2026-12-07", "2026-12-09");
check("call title", t === "Call Sarah Whitfield about quote #Q-0001 (£208.50) — viewed 2 days ago", t);
check("call title, unopened", callFollowUpTitle("A", "#Q-1", "£1.00", null, "2026-12-09").endsWith("not opened yet"));
const r = renderQuoteTemplate("Hi {name}, {quoteNumber} {total} {link} {expiry} {senderName} {typo}", { name: "Sarah", quoteNumber: "#Q-1", total: "£10.00", link: "L", expiry: "1 Jan", senderName: "Roman" });
check("template: every placeholder, unknown left visible", r === "Hi Sarah, #Q-1 £10.00 L 1 Jan Roman {typo}", r);

// Awaiting reply
check("awaiting reply: SENT / VIEWED not expired", isAwaitingReply("SENT", false) && isAwaitingReply("VIEWED", false) && !isAwaitingReply("SENT", true) && !isAwaitingReply("APPROVED", false) && !isAwaitingReply("DRAFT", false));

if (failed) {
  console.log("\nSome quote follow-up checks FAILED.");
  process.exit(1);
}
console.log("\nAll quote follow-up checks passed.");
