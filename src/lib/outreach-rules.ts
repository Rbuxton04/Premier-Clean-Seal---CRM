// Phase 4B, sections 1-2 -- commercial outreach: labels, and the ONE place
// that decides what happens after an activity is logged on a prospect (the
// owner's rule: email first, then a phone call N working days later).
// Pure (no DB, no Next, no imports) and proven by
// scripts/check-outreach-rules.mjs.
//
// Dates: the rules return offsets ("3 working days", "today", "ask for a
// date"); prospect.service.ts turns them into dates with addWorkingDays()
// and the org's working pattern + bank holidays, so this module needs no
// calendar of its own.

export const prospectTypes = [
  "HOTEL", "HOTEL_GROUP", "FACILITIES_MANAGER", "MAIN_CONTRACTOR", "LETTING_AGENT", "HOUSING_PROVIDER", "OFFICE_OR_PUBLIC_BUILDING", "OTHER",
] as const;
export type ProspectType = (typeof prospectTypes)[number];
export const prospectTypeLabels: Record<ProspectType, string> = {
  HOTEL: "Hotel",
  HOTEL_GROUP: "Hotel group",
  FACILITIES_MANAGER: "Facilities manager",
  MAIN_CONTRACTOR: "Main contractor",
  LETTING_AGENT: "Letting agent",
  HOUSING_PROVIDER: "Housing provider",
  OFFICE_OR_PUBLIC_BUILDING: "Office / public building",
  OTHER: "Other",
};

export const prospectStages = ["TO_CONTACT", "CONTACTED", "IN_CONVERSATION", "SITE_VISIT", "QUOTED", "WON", "LOST", "NOT_NOW"] as const;
export type ProspectStage = (typeof prospectStages)[number];
export const prospectStageLabels: Record<ProspectStage, string> = {
  TO_CONTACT: "To contact",
  CONTACTED: "Contacted",
  IN_CONVERSATION: "In conversation",
  SITE_VISIT: "Site visit",
  QUOTED: "Quoted",
  WON: "Won",
  LOST: "Lost",
  NOT_NOW: "Not now",
};
/** The board's open columns, in order. WON / LOST / NOT_NOW are collapsed columns after these. */
export const activeStages = ["TO_CONTACT", "CONTACTED", "IN_CONVERSATION", "SITE_VISIT", "QUOTED"] as const satisfies readonly ProspectStage[];
export const closedStages = ["WON", "LOST", "NOT_NOW"] as const satisfies readonly ProspectStage[];

/** How far along the pipeline a stage is (closed stages aren't ranked). */
const stageRank: Partial<Record<ProspectStage, number>> = { TO_CONTACT: 0, CONTACTED: 1, IN_CONVERSATION: 2, SITE_VISIT: 3, QUOTED: 4, WON: 5 };
export function stageRankOf(stage: ProspectStage): number | null {
  return stageRank[stage] ?? null;
}

export const activityKinds = ["EMAIL_SENT", "CALL", "VOICEMAIL", "MEETING", "SITE_VISIT", "LINKEDIN", "LETTER", "NOTE"] as const;
export type ActivityKind = (typeof activityKinds)[number];
/** STAGE_CHANGE is written by the app itself, never chosen by a person. */
export type ActivityKindWithStage = ActivityKind | "STAGE_CHANGE";
export const activityKindLabels: Record<ActivityKindWithStage, string> = {
  EMAIL_SENT: "Emailed",
  CALL: "Called",
  VOICEMAIL: "Left a voicemail",
  MEETING: "Meeting",
  SITE_VISIT: "Site visit",
  LINKEDIN: "LinkedIn",
  LETTER: "Letter",
  NOTE: "Note",
  STAGE_CHANGE: "Stage changed",
};

export const outcomes = ["NO_ANSWER", "SPOKE", "INTERESTED", "NOT_INTERESTED", "CALL_BACK", "SEND_INFO", "BOOKED_VISIT"] as const;
export type Outcome = (typeof outcomes)[number];
export const outcomeLabels: Record<Outcome, string> = {
  NO_ANSWER: "No answer",
  SPOKE: "Spoke",
  INTERESTED: "Interested",
  NOT_INTERESTED: "Not interested",
  CALL_BACK: "Call back",
  SEND_INFO: "Send info",
  BOOKED_VISIT: "Booked a visit",
};
/** Outcomes that make sense for a call or voicemail (the quick-log form shows these). */
export const callOutcomes: readonly Outcome[] = outcomes;

export const TRY_AGAIN_WORKING_DAYS = 2;
export const DEFAULT_CALL_AFTER_DAYS = 3;

/** When a follow-up made by a rule is due. */
export type FollowUpWhen =
  | { workingDays: number }
  /** Due today. */
  | { today: true }
  /** The person picks the date (call back). */
  | { askDate: true };

export type RuleFollowUp = { kind: "CALL" | "EMAIL"; when: FollowUpWhen; title: string };

/** One-tap choices shown after logging, none of which happen unless tapped. */
export type RuleOffer =
  | "TRY_AGAIN" // "Try again in 2 working days"
  | "CREATE_ENQUIRY" // a booked visit: make an enquiry with the site-visit date
  | "MARK_LOST"
  | "MARK_NOT_NOW";

export type RuleResult = {
  /** A follow-up the app creates straight away (null = none). An askDate one is created once the date is given. */
  followUp: RuleFollowUp | null;
  /** A stage to suggest (one tap to accept, ignored otherwise). Never backwards along the pipeline. */
  suggestedStage: ProspectStage | null;
  /**
   * The one stage move the app makes itself: a call that booked a site
   * visit moves the prospect to Site visit (the brief's "moves the stage").
   * Still reversible by dragging it back on the board.
   */
  applyStage: ProspectStage | null;
  offers: RuleOffer[];
};

export type RuleInput = {
  kind: ActivityKind;
  outcome: Outcome | null;
  stage: ProspectStage;
  /** Settings -> Outreach: working days between an email and the call. */
  callAfterDays: number;
  /** For follow-up titles. */
  prospectName: string;
  contactName: string | null;
  /** The email's date, already formatted (e.g. "Thu 17 Dec"). */
  dateLabel: string;
};

/**
 * Only suggest moving forward: from TO_CONTACT a first email suggests
 * CONTACTED; from CONTACTED an email suggests nothing. A prospect that is
 * LOST or NOT_NOW and gets contacted again is suggested back onto the
 * board; a WON one is never moved by a rule.
 */
export function forwardStage(current: ProspectStage, target: ProspectStage): ProspectStage | null {
  if (current === target || current === "WON") return null;
  if (current === "LOST" || current === "NOT_NOW") return target;
  const a = stageRankOf(current);
  const b = stageRankOf(target);
  return a != null && b != null && b > a ? target : null;
}

function callTitle(i: RuleInput, why: string): string {
  const who = i.contactName ? `${i.contactName} at ${i.prospectName}` : i.prospectName;
  return `Call ${who} — ${why}`;
}

export function outreachRule(i: RuleInput): RuleResult {
  const none: RuleResult = { followUp: null, suggestedStage: null, applyStage: null, offers: [] };
  const days = Number.isFinite(i.callAfterDays) && i.callAfterDays >= 1 ? Math.round(i.callAfterDays) : DEFAULT_CALL_AFTER_DAYS;

  switch (i.kind) {
    case "EMAIL_SENT":
      return {
        ...none,
        followUp: { kind: "CALL", when: { workingDays: days }, title: callTitle(i, `follow up email sent ${i.dateLabel}`) },
        suggestedStage: forwardStage(i.stage, "CONTACTED"),
      };

    case "CALL":
    case "VOICEMAIL": {
      // A voicemail is a call nobody answered.
      const outcome: Outcome | null = i.kind === "VOICEMAIL" ? i.outcome ?? "NO_ANSWER" : i.outcome;
      const contacted = forwardStage(i.stage, "CONTACTED");
      switch (outcome) {
        case "CALL_BACK":
          return { ...none, followUp: { kind: "CALL", when: { askDate: true }, title: callTitle(i, "they asked us to call back") }, suggestedStage: forwardStage(i.stage, "IN_CONVERSATION") };
        case "NO_ANSWER":
          return { ...none, suggestedStage: contacted, offers: ["TRY_AGAIN"] };
        case "SEND_INFO":
          return {
            ...none,
            followUp: { kind: "EMAIL", when: { today: true }, title: `Email info to ${i.contactName ? `${i.contactName} at ` : ""}${i.prospectName}` },
            suggestedStage: forwardStage(i.stage, "IN_CONVERSATION"),
          };
        case "BOOKED_VISIT":
          return { ...none, applyStage: forwardStage(i.stage, "SITE_VISIT"), offers: ["CREATE_ENQUIRY"] };
        case "NOT_INTERESTED":
          return { ...none, offers: ["MARK_LOST", "MARK_NOT_NOW"] };
        case "SPOKE":
        case "INTERESTED":
          return { ...none, suggestedStage: forwardStage(i.stage, "IN_CONVERSATION") };
        default:
          return { ...none, suggestedStage: contacted };
      }
    }

    case "MEETING":
      return { ...none, suggestedStage: forwardStage(i.stage, "IN_CONVERSATION") };
    case "SITE_VISIT":
      return { ...none, suggestedStage: forwardStage(i.stage, "SITE_VISIT") };
    case "LINKEDIN":
    case "LETTER":
      return { ...none, suggestedStage: forwardStage(i.stage, "CONTACTED") };
    case "NOTE":
      return none;
  }
}

/** What dragging a card to a stage asks for first (the same prompts as logging a call). */
export type StageMovePrompt = "NOT_NOW_DATE" | "LOST_REASON" | "OFFER_ENQUIRY" | "LINK_CUSTOMER" | null;
export function stageMovePrompt(to: ProspectStage): StageMovePrompt {
  switch (to) {
    case "NOT_NOW":
      return "NOT_NOW_DATE";
    case "LOST":
      return "LOST_REASON";
    case "SITE_VISIT":
      return "OFFER_ENQUIRY";
    case "WON":
      return "LINK_CUSTOMER";
    default:
      return null;
  }
}

type Ymd = string;

/** Same day n months later, clamped to the month's last day (31 Aug + 6m = 28/29 Feb). */
export function addMonthsYmd(d: Ymd, n: number): Ymd {
  const [y, m, day] = d.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day, last))).toISOString().slice(0, 10);
}

/** "Recontact on" quick picks for NOT_NOW: 3, 6 and 12 months from today. */
export function notNowQuickPicks(today: Ymd): Array<{ months: 3 | 6 | 12; date: Ymd }> {
  return ([3, 6, 12] as const).map((months) => ({ months, date: addMonthsYmd(today, months) }));
}

export type BoardColumn = ProspectStage;

/**
 * Which column a prospect shows in today. NOT_NOW prospects whose recontact
 * date has arrived come back to CONTACTED (they were spoken to before) --
 * the daily run also moves them for real, this just means the board is
 * right even before it has.
 */
export function boardColumn(p: { stage: ProspectStage; notNowUntil: Ymd | null }, today: Ymd): BoardColumn {
  if (p.stage === "NOT_NOW" && p.notNowUntil && p.notNowUntil <= today) return "CONTACTED";
  return p.stage;
}

/** NOT_NOW prospects due back today (for the daily run). */
export function isRecontactDue(p: { stage: ProspectStage; notNowUntil: Ymd | null }, today: Ymd): boolean {
  return p.stage === "NOT_NOW" && !!p.notNowUntil && p.notNowUntil <= today;
}

/** "Emailed 2 days ago", "Called today", "No contact yet". */
export function lastActivityPhrase(last: { kind: ActivityKindWithStage; date: Ymd } | null, today: Ymd): string {
  if (!last) return "No contact yet";
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${last.date}T00:00:00Z`)) / 86_400_000);
  const when = days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return `${activityKindLabels[last.kind]} ${when}`;
}

/** The latest activity that counts as contact (stage changes and notes don't). */
export function isContactActivity(kind: ActivityKindWithStage): boolean {
  return kind !== "STAGE_CHANGE" && kind !== "NOTE";
}
