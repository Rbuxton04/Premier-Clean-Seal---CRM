// Standalone proof of src/lib/outreach-rules.ts (Phase 4B, sections 1-2) --
// the email -> call rhythm: what each logged activity / call outcome
// creates (follow-up kind and when) and which stage it suggests; plus the
// real due dates via addWorkingDays (src/lib/crew-capacity.ts) across a
// weekend and bank holidays, NOT_NOW quick picks and the board's
// "comes back on the recontact date" rule.
// Run with: node --experimental-strip-types scripts/check-outreach-rules.mjs
import {
  outreachRule, forwardStage, stageMovePrompt, notNowQuickPicks, addMonthsYmd, boardColumn, isRecontactDue, lastActivityPhrase, isContactActivity,
} from "../src/lib/outreach-rules.ts";
import { addWorkingDays } from "../src/lib/crew-capacity.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const base = { outcome: null, stage: "TO_CONTACT", callAfterDays: 3, prospectName: "The Grand Hotel", contactName: "Sarah Jones", dateLabel: "Thu 24 Dec" };
const rule = (over) => outreachRule({ ...base, ...over });

console.log("Email -> call:");
let r = rule({ kind: "EMAIL_SENT" });
check("email creates a CALL follow-up", r.followUp?.kind === "CALL", JSON.stringify(r.followUp));
check("... 3 working days later (setting)", eq(r.followUp?.when, { workingDays: 3 }), JSON.stringify(r.followUp?.when));
check("... titled per the brief", r.followUp?.title === "Call Sarah Jones at The Grand Hotel — follow up email sent Thu 24 Dec", r.followUp?.title);
check("first email on TO_CONTACT suggests CONTACTED", r.suggestedStage === "CONTACTED", r.suggestedStage);
check("... never applied by itself", r.applyStage === null, r.applyStage);
check("setting 4 -> 4 working days", eq(rule({ kind: "EMAIL_SENT", callAfterDays: 4 }).followUp?.when, { workingDays: 4 }), "");
check("bad setting falls back to 3", eq(rule({ kind: "EMAIL_SENT", callAfterDays: 0 }).followUp?.when, { workingDays: 3 }), "");
check("email on CONTACTED suggests nothing", rule({ kind: "EMAIL_SENT", stage: "CONTACTED" }).suggestedStage === null, "");
check("email on IN_CONVERSATION never suggests going back", rule({ kind: "EMAIL_SENT", stage: "IN_CONVERSATION" }).suggestedStage === null, "");
check("no contact name -> 'Call The Grand Hotel'", rule({ kind: "EMAIL_SENT", contactName: null }).followUp?.title.startsWith("Call The Grand Hotel — "), "");

console.log("Real due dates (England & Wales 2026 bank holidays, Mon-Fri):");
const pattern = { workingWeekdays: [1, 2, 3, 4, 5], bankHolidays: ["2026-08-31", "2026-12-25", "2026-12-28"], countBankHolidays: true };
check("email Thu 24 Dec -> call Thu 31 Dec (skips Christmas, weekend, Boxing Day sub)", addWorkingDays("2026-12-24", 3, pattern) === "2026-12-31", addWorkingDays("2026-12-24", 3, pattern));
check("email Fri 28 Aug -> call Thu 3 Sep (weekend + August bank holiday)", addWorkingDays("2026-08-28", 3, pattern) === "2026-09-03", addWorkingDays("2026-08-28", 3, pattern));
check("email Wed 16 Dec -> call Mon 21 Dec (weekend only)", addWorkingDays("2026-12-16", 3, pattern) === "2026-12-21", addWorkingDays("2026-12-16", 3, pattern));
check("email on a Saturday counts from Monday (Sat 19 -> Wed 23)", addWorkingDays("2026-12-19", 3, pattern) === "2026-12-23", addWorkingDays("2026-12-19", 3, pattern));
check("try again in 2 working days: Thu 24 Dec -> Wed 30 Dec", addWorkingDays("2026-12-24", 2, pattern) === "2026-12-30", addWorkingDays("2026-12-24", 2, pattern));

console.log("Call outcomes:");
r = rule({ kind: "CALL", outcome: "CALL_BACK", stage: "CONTACTED" });
check("CALL_BACK asks for a date for a CALL follow-up", r.followUp?.kind === "CALL" && eq(r.followUp.when, { askDate: true }), JSON.stringify(r.followUp));
check("CALL_BACK suggests IN_CONVERSATION", r.suggestedStage === "IN_CONVERSATION", r.suggestedStage);
r = rule({ kind: "CALL", outcome: "NO_ANSWER", stage: "CONTACTED" });
check("NO_ANSWER offers 'try again' (one tap, nothing created yet)", r.followUp === null && eq(r.offers, ["TRY_AGAIN"]), JSON.stringify(r));
check("NO_ANSWER on CONTACTED suggests nothing", r.suggestedStage === null, r.suggestedStage);
r = rule({ kind: "VOICEMAIL", stage: "TO_CONTACT" });
check("VOICEMAIL = no answer: offers try again", eq(r.offers, ["TRY_AGAIN"]) && r.followUp === null, JSON.stringify(r));
check("VOICEMAIL on TO_CONTACT suggests CONTACTED", r.suggestedStage === "CONTACTED", r.suggestedStage);
r = rule({ kind: "CALL", outcome: "SEND_INFO", stage: "CONTACTED" });
check("SEND_INFO creates an EMAIL follow-up for today", r.followUp?.kind === "EMAIL" && eq(r.followUp.when, { today: true }), JSON.stringify(r.followUp));
check("... titled 'Email info to Sarah Jones at The Grand Hotel'", r.followUp?.title === "Email info to Sarah Jones at The Grand Hotel", r.followUp?.title);
r = rule({ kind: "CALL", outcome: "BOOKED_VISIT", stage: "IN_CONVERSATION" });
check("BOOKED_VISIT moves the stage to SITE_VISIT", r.applyStage === "SITE_VISIT" && r.suggestedStage === null, JSON.stringify(r));
check("... and offers to create an enquiry", eq(r.offers, ["CREATE_ENQUIRY"]), JSON.stringify(r.offers));
check("BOOKED_VISIT on QUOTED doesn't move it back", rule({ kind: "CALL", outcome: "BOOKED_VISIT", stage: "QUOTED" }).applyStage === null, "");
r = rule({ kind: "CALL", outcome: "NOT_INTERESTED", stage: "IN_CONVERSATION" });
check("NOT_INTERESTED offers LOST or NOT_NOW, changes nothing", eq(r.offers, ["MARK_LOST", "MARK_NOT_NOW"]) && !r.followUp && !r.suggestedStage && !r.applyStage, JSON.stringify(r));
check("SPOKE suggests IN_CONVERSATION", rule({ kind: "CALL", outcome: "SPOKE", stage: "CONTACTED" }).suggestedStage === "IN_CONVERSATION", "");
check("INTERESTED from TO_CONTACT suggests IN_CONVERSATION", rule({ kind: "CALL", outcome: "INTERESTED" }).suggestedStage === "IN_CONVERSATION", "");
check("a call with no outcome on TO_CONTACT suggests CONTACTED", rule({ kind: "CALL" }).suggestedStage === "CONTACTED", "");

console.log("Other activities:");
check("MEETING suggests IN_CONVERSATION", rule({ kind: "MEETING", stage: "CONTACTED" }).suggestedStage === "IN_CONVERSATION", "");
check("SITE_VISIT suggests SITE_VISIT", rule({ kind: "SITE_VISIT", stage: "IN_CONVERSATION" }).suggestedStage === "SITE_VISIT", "");
check("LINKEDIN on TO_CONTACT suggests CONTACTED", rule({ kind: "LINKEDIN" }).suggestedStage === "CONTACTED", "");
check("NOTE does nothing", eq(rule({ kind: "NOTE" }), { followUp: null, suggestedStage: null, applyStage: null, offers: [] }), JSON.stringify(rule({ kind: "NOTE" })));

console.log("Stage suggestions are never backwards:");
check("CONTACTED -> TO_CONTACT: none", forwardStage("CONTACTED", "TO_CONTACT") === null, "");
check("WON: never moved", forwardStage("WON", "CONTACTED") === null, "");
check("NOT_NOW contacted again: suggested back onto the board", forwardStage("NOT_NOW", "CONTACTED") === "CONTACTED", "");
check("LOST contacted again: suggested back", forwardStage("LOST", "IN_CONVERSATION") === "IN_CONVERSATION", "");
check("email on a WON prospect: still a call follow-up, no stage", (() => { const x = rule({ kind: "EMAIL_SENT", stage: "WON" }); return x.followUp && x.suggestedStage === null; })(), "");

console.log("Drag prompts:");
check("to NOT_NOW asks for a recontact date", stageMovePrompt("NOT_NOW") === "NOT_NOW_DATE", "");
check("to LOST asks for a reason", stageMovePrompt("LOST") === "LOST_REASON", "");
check("to SITE_VISIT offers an enquiry", stageMovePrompt("SITE_VISIT") === "OFFER_ENQUIRY", "");
check("to WON links the customer", stageMovePrompt("WON") === "LINK_CUSTOMER", "");
check("to IN_CONVERSATION asks nothing", stageMovePrompt("IN_CONVERSATION") === null, "");

console.log("NOT_NOW:");
check("quick picks from 17 Dec 2026: 17 Mar / 17 Jun / 17 Dec 2027", eq(notNowQuickPicks("2026-12-17").map((p) => p.date), ["2027-03-17", "2027-06-17", "2027-12-17"]), JSON.stringify(notNowQuickPicks("2026-12-17")));
check("31 Aug + 6 months = 28 Feb", addMonthsYmd("2026-08-31", 6) === "2027-02-28", addMonthsYmd("2026-08-31", 6));
check("30 Nov + 3 months = 28 Feb (clamped)", addMonthsYmd("2026-11-30", 3) === "2027-02-28", addMonthsYmd("2026-11-30", 3));
const nn = { stage: "NOT_NOW", notNowUntil: "2027-03-17" };
check("hidden (NOT_NOW column) the day before", boardColumn(nn, "2027-03-16") === "NOT_NOW" && !isRecontactDue(nn, "2027-03-16"), "");
check("back on the board (CONTACTED) on the recontact date", boardColumn(nn, "2027-03-17") === "CONTACTED" && isRecontactDue(nn, "2027-03-17"), "");
check("... and after it", boardColumn(nn, "2027-04-01") === "CONTACTED", "");
check("NOT_NOW with no date stays put", boardColumn({ stage: "NOT_NOW", notNowUntil: null }, "2030-01-01") === "NOT_NOW", "");
check("other stages are unaffected", boardColumn({ stage: "QUOTED", notNowUntil: null }, "2027-01-01") === "QUOTED", "");

console.log("Card wording:");
check("'Emailed 2 days ago'", lastActivityPhrase({ kind: "EMAIL_SENT", date: "2026-12-15" }, "2026-12-17") === "Emailed 2 days ago", lastActivityPhrase({ kind: "EMAIL_SENT", date: "2026-12-15" }, "2026-12-17"));
check("'Called today'", lastActivityPhrase({ kind: "CALL", date: "2026-12-17" }, "2026-12-17") === "Called today", "");
check("'Meeting yesterday'", lastActivityPhrase({ kind: "MEETING", date: "2026-12-16" }, "2026-12-17") === "Meeting yesterday", "");
check("'No contact yet'", lastActivityPhrase(null, "2026-12-17") === "No contact yet", "");
check("stage changes and notes aren't contact", !isContactActivity("STAGE_CHANGE") && !isContactActivity("NOTE") && isContactActivity("VOICEMAIL"), "");

if (failed) {
  console.log("\nSome outreach rule checks FAILED.");
  process.exit(1);
}
console.log("\nAll outreach rule checks passed.");
