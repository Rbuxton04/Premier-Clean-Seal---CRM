// Phase 4B, section 4 -- tender due dates. Pure (no imports): the countdown
// shown on the dashboard and enquiry board, when the 7-day and 2-day alerts
// show, when the "Prepare tender" follow-up falls, and which stage "Mark
// submitted" moves an enquiry to. Proven by scripts/check-tender-math.mjs.

type Ymd = string;

/** Alerts show from this many days before the due date... */
export const TENDER_ALERT_FIRST_DAYS = 7;
/** ...and turn urgent (red) from this many. */
export const TENDER_ALERT_URGENT_DAYS = 2;
/** The "Prepare tender" follow-up is due this many working days before the deadline. */
export const TENDER_PREP_WORKING_DAYS = 5;
/** Default time of day for a deadline when only a date is given (portals usually close at noon). */
export const TENDER_DEFAULT_TIME = "12:00";

const dayNumber = (ymd: Ymd) => Math.round(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / 86_400_000);

/** Calendar days from today to the due date (UK dates): 0 = due today, negative = overdue. */
export function tenderDaysLeft(dueYmd: Ymd, todayYmd: Ymd): number {
  return dayNumber(dueYmd) - dayNumber(todayYmd);
}

export type TenderAlertLevel = "SEVEN_DAY" | "TWO_DAY" | "OVERDUE";

/**
 * Which alert, if any: none more than 7 days out; "SEVEN_DAY" (amber) from
 * 7 days down to 3; "TWO_DAY" (red) from 2 days to the day itself; then
 * "OVERDUE" (red, bold). Never once the tender is submitted.
 */
export function tenderAlertLevel(dueYmd: Ymd, todayYmd: Ymd, submitted: boolean): TenderAlertLevel | null {
  if (submitted) return null;
  const d = tenderDaysLeft(dueYmd, todayYmd);
  if (d < 0) return "OVERDUE";
  if (d <= TENDER_ALERT_URGENT_DAYS) return "TWO_DAY";
  if (d <= TENDER_ALERT_FIRST_DAYS) return "SEVEN_DAY";
  return null;
}

/**
 * "Due in 5 days" / "Due tomorrow 12:00" / "Due today 17:00" / "Overdue by
 * 2 days". Time is shown when the deadline is today or tomorrow.
 */
export function tenderCountdown(dueYmd: Ymd, dueTime: string, todayYmd: Ymd, submitted: boolean): string {
  if (submitted) return "Submitted";
  const d = tenderDaysLeft(dueYmd, todayYmd);
  if (d < 0) return `Overdue by ${-d} day${d === -1 ? "" : "s"}`;
  if (d === 0) return `Due today ${dueTime}`;
  if (d === 1) return `Due tomorrow ${dueTime}`;
  return `Due in ${d} days`;
}

/** True when the countdown should be red: under 2 days left, or overdue. */
export function tenderIsUrgent(dueYmd: Ymd, todayYmd: Ymd, submitted: boolean): boolean {
  return !submitted && tenderDaysLeft(dueYmd, todayYmd) < TENDER_ALERT_URGENT_DAYS;
}

/**
 * When the "Prepare tender" follow-up is due: 5 working days before the
 * deadline, but never in the past -- a tender logged with only 3 days to go
 * gets its prep reminder today.
 */
export function tenderPrepDate(dueYmd: Ymd, todayYmd: Ymd, addWorkingDays: (d: Ymd, n: number) => Ymd): Ymd {
  const d = addWorkingDays(dueYmd, -TENDER_PREP_WORKING_DAYS);
  return d < todayYmd ? todayYmd : d;
}

export const tenderSubmitStages = ["QUOTED", "WAITING_DECISION"] as const;
export type TenderSubmitStage = (typeof tenderSubmitStages)[number];

// Enquiry stages in board order; anything at or past QUOTED is already "sent".
const enquiryStageOrder = ["NEW", "CONTACTED", "SITE_VISIT_BOOKED", "QUOTED", "WAITING_DECISION", "ACCEPTED", "REJECTED", "BOOKED", "COMPLETED", "FOLLOW_UP"] as const;

/**
 * The stage after "Mark submitted": the one picked (Quoted or Waiting for
 * decision), but never backwards -- an enquiry already at Waiting for
 * decision, accepted or beyond keeps its stage.
 */
export function stageAfterSubmit(current: string, picked: TenderSubmitStage): string {
  const cur = enquiryStageOrder.indexOf(current as (typeof enquiryStageOrder)[number]);
  const target = enquiryStageOrder.indexOf(picked);
  if (cur < 0) return picked;
  return cur >= target ? current : picked;
}

/** Prep follow-up title, per the brief. */
export function tenderPrepTitle(reference: string | null, customer: string): string {
  return `Prepare tender ${reference?.trim() ? reference.trim() : "(no ref)"} for ${customer}`;
}
