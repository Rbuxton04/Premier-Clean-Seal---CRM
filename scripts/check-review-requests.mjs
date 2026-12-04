// Standalone proof of src/lib/review-math.ts (Phase 4A, section 5) -- who
// gets a Google review request and when, one per job, none to the same
// customer within 12 months, channels (email / SMS), the single reminder,
// review-link validation, templates, the Marketing page click rate, and that
// there is no rating filter (the satisfaction rating is never an input).
// Run with: node --experimental-strip-types scripts/check-review-requests.mjs
import { readFileSync } from "node:fs";
import {
  isValidReviewLink, isUkMobile, firstName, addCalendarDays, reviewChannels, channelLabel, reviewEligibility,
  reminderDue, renderReviewTemplate, reviewStats, defaultReviewEmailBody, defaultReviewSmsBody,
} from "../src/lib/review-math.ts";

let failed = false;
function check(label, condition, detail = "") {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

// Links and numbers
check("valid https review link", isValidReviewLink("https://g.page/r/CabcDEF/review") && isValidReviewLink(" https://search.google.com/local/writereview?placeid=X "));
check("rejects http, no host, junk, credentials", !isValidReviewLink("http://g.page/r/x") && !isValidReviewLink("https://localhost/x") && !isValidReviewLink("g.page/r/x") && !isValidReviewLink("https://u:p@g.page/x"));
check("UK mobiles", isUkMobile("07700 900123") && isUkMobile("+44 7700 900123") && isUkMobile("0044-7700-900123"));
check("not mobiles", !isUkMobile("01942 123456") && !isUkMobile("0770090012") && !isUkMobile(null) && !isUkMobile(""));
check("first name", firstName("Sarah Whitfield") === "Sarah" && firstName("  Bob ") === "Bob");
check("calendar days across month end", addCalendarDays("2026-12-31", 1) === "2027-01-01" && addCalendarDays("2026-03-01", -1) === "2026-02-28");

// Channels
const cust = { email: "a@b.com", phone: "07700900123", unsubscribed: false, smsStopped: false };
const smsOn = { configured: true, hasTemplate: true };
check("email + SMS when both possible", channelLabel(reviewChannels(cust, smsOn)) === "BOTH");
check("email only when no SMS template", channelLabel(reviewChannels(cust, { configured: true, hasTemplate: false })) === "EMAIL");
check("email only when Twilio not set up", channelLabel(reviewChannels(cust, { configured: false, hasTemplate: true })) === "EMAIL");
check("SMS only when no email", channelLabel(reviewChannels({ ...cust, email: null }, smsOn)) === "SMS");
check("no SMS to a landline", channelLabel(reviewChannels({ ...cust, email: null, phone: "01942123456" }, smsOn)) === null);
check("no SMS after STOP", channelLabel(reviewChannels({ ...cust, smsStopped: true }, smsOn)) === "EMAIL");
check("nothing when unsubscribed", channelLabel(reviewChannels({ ...cust, unsubscribed: true }, smsOn)) === null);

// Eligibility (completed Mon 7 Dec 2026, sector switched on 1 Dec, delay 1 day)
const on = new Date("2026-12-01T09:00:00Z");
const base = {
  jobStatus: "COMPLETED", jobDeleted: false, completedDate: "2026-12-07", completedAt: new Date("2026-12-07T15:00:00Z"),
  sectorEnabledAt: on, customerDeleted: false, channels: { email: true, sms: false }, alreadyRequested: false, lastRequestToCustomer: null,
};
check("same day: too soon", reviewEligibility(base, "2026-12-07", 1) === "TOO_SOON");
check("next day: eligible", reviewEligibility(base, "2026-12-08", 1) === null);
check("delay 0: same day eligible", reviewEligibility(base, "2026-12-07", 0) === null);
check("delay 3: due on the 10th", reviewEligibility(base, "2026-12-09", 3) === "TOO_SOON" && reviewEligibility(base, "2026-12-10", 3) === null);
check("sector off", reviewEligibility({ ...base, sectorEnabledAt: null }, "2026-12-08", 1) === "OFF");
check("completed before switched on", reviewEligibility({ ...base, completedAt: new Date("2026-11-30T12:00:00Z"), completedDate: "2026-11-30" }, "2026-12-08", 1) === "BEFORE_SWITCHED_ON");
check("not completed", reviewEligibility({ ...base, jobStatus: "BOOKED" }, "2026-12-08", 1) === "NOT_COMPLETED");
check("one per job", reviewEligibility({ ...base, alreadyRequested: true }, "2026-12-08", 1) === "ALREADY_SENT");
check("asked 6 months ago: skipped", reviewEligibility({ ...base, lastRequestToCustomer: "2026-06-08" }, "2026-12-08", 1) === "ASKED_RECENTLY");
check("asked 13 months ago: eligible", reviewEligibility({ ...base, lastRequestToCustomer: "2025-11-01" }, "2026-12-08", 1) === null);
check("no contact", reviewEligibility({ ...base, channels: { email: false, sms: false } }, "2026-12-08", 1) === "NO_CONTACT");
check("deleted job / customer", reviewEligibility({ ...base, jobDeleted: true }, "2026-12-08", 1) === "DELETED" && reviewEligibility({ ...base, customerDeleted: true }, "2026-12-08", 1) === "DELETED");
check("manual: ignores off / timing / 12 months", reviewEligibility({ ...base, sectorEnabledAt: null, lastRequestToCustomer: "2026-12-01" }, "2026-12-07", 5, true) === null);
check("manual: still once per job", reviewEligibility({ ...base, alreadyRequested: true }, "2026-12-08", 1, true) === "ALREADY_SENT");
check("manual: still never to an unreachable customer", reviewEligibility({ ...base, channels: { email: false, sms: false } }, "2026-12-08", 1, true) === "NO_CONTACT");

// No rating filter: the candidate has no rating field and the module never mentions one in code.
const src = readFileSync(new URL("../src/lib/review-math.ts", import.meta.url), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
check("no rating filter in the rules (satisfactionRating / rating never used)", !/satisfaction|rating/i.test(src));
check("a 1-star job is eligible exactly like a 5-star one", reviewEligibility({ ...base, satisfactionRating: 1 }, "2026-12-08", 1) === null && reviewEligibility({ ...base, satisfactionRating: 5 }, "2026-12-08", 1) === null);

// Reminder
const r = { sentDate: "2026-12-08", clicked: false, reminded: false };
check("reminder: not before 7 days", !reminderDue(r, "2026-12-14", true, true));
check("reminder: on day 7", reminderDue(r, "2026-12-15", true, true));
check("reminder: off by default setting", !reminderDue(r, "2026-12-15", false, true));
check("reminder: not if clicked", !reminderDue({ ...r, clicked: true }, "2026-12-20", true, true));
check("reminder: only once", !reminderDue({ ...r, reminded: true }, "2026-12-20", true, true));
check("reminder: not if now unreachable", !reminderDue(r, "2026-12-20", true, false));

// Templates
const t = renderReviewTemplate(defaultReviewEmailBody, { name: "Sarah Whitfield", link: "https://x/r/abc" });
check("email template: first name and link", t.startsWith("Hi Sarah,") && t.includes("https://x/r/abc"), t.slice(0, 40));
check("default SMS has STOP wording and fits", defaultReviewSmsBody.includes("STOP") && renderReviewTemplate(defaultReviewSmsBody, { name: "Sarah", link: "https://pcs.example/r/0123456789abcdef0123456789abcdef0123" }).length <= 320);
check("unknown placeholder left visible", renderReviewTemplate("{name} {oops}", { name: "A B", link: "" }) === "A B {oops}");

// Marketing stats (hand count: 5 domestic sent, 2 clicked = 40%; 2 commercial, 1 clicked = 50%; all 7/3 = 42.9%)
const rows = [
  ...Array.from({ length: 5 }, (_, i) => ({ sector: "DOMESTIC", clicked: i < 2 })),
  { sector: "COMMERCIAL", clicked: true },
  { sector: "COMMERCIAL", clicked: false },
];
const st = reviewStats(rows);
check("stats: all 7 sent, 3 clicked, 42.9%", st[0].sent === 7 && st[0].clicked === 3 && st[0].clickRate === 42.9, JSON.stringify(st[0]));
check("stats: domestic 40%, commercial 50%", st[1].clickRate === 40 && st[2].clickRate === 50, JSON.stringify(st.slice(1)));
check("stats: none sent -> no rate", reviewStats([])[0].clickRate === null);

if (failed) {
  console.log("\nSome review request checks FAILED.");
  process.exit(1);
}
console.log("\nAll review request checks passed.");
