// Phase 4A, section 4 -- quote follow-up rules. Pure (no DB, no Next, no
// imports): used by the cron run, "Send follow-up now", the quote page's
// timeline and Settings -> Quote follow-ups, and proven by
// scripts/check-quote-follow-ups.mjs. Working-day dates are worked out by
// the caller (addWorkingDays in crew-capacity.ts) and passed in, so this
// file stays import-free.

export type QuoteFollowUpKind = "CALL" | "EMAIL";

export type QuoteFollowUpStep = {
  step: 1 | 2 | 3;
  kind: QuoteFollowUpKind;
  enabled: boolean;
  /** Working days after the quote was sent. */
  offsetDays: number;
  /** EMAIL steps only (ignored for the CALL step). */
  subject: string;
  body: string;
};

export const quoteLostReasons = ["PRICE", "TIMING", "WENT_ELSEWHERE", "NO_RESPONSE", "DID_IT_THEMSELVES", "SCOPE_CHANGED", "OTHER"] as const;
export type QuoteLostReason = (typeof quoteLostReasons)[number];
export const quoteLostReasonLabels: Record<QuoteLostReason, string> = {
  PRICE: "Price",
  TIMING: "Timing",
  WENT_ELSEWHERE: "Went with someone else",
  NO_RESPONSE: "No response",
  DID_IT_THEMSELVES: "Did it themselves",
  SCOPE_CHANGED: "Job changed / not needed",
  OTHER: "Other",
};

export const QUOTE_FOLLOW_UP_PLACEHOLDERS = ["name", "quoteNumber", "total", "link", "expiry", "senderName"] as const;

/** The starting schedule (also what the migration seeds): a call reminder at +3 on; the two emails at +7 and +14 off. */
export function defaultQuoteFollowUpSteps(): QuoteFollowUpStep[] {
  return [
    { step: 1, kind: "CALL", enabled: true, offsetDays: 3, subject: "", body: "" },
    {
      step: 2,
      kind: "EMAIL",
      enabled: false,
      offsetDays: 7,
      subject: "Your quote {quoteNumber} from Premier Clean & Seal",
      body:
        "Hi {name},\n\nJust checking our quote {quoteNumber} for {total} reached you safely. You can look over it and accept it online here:\n{link}\n\nIf anything needs changing, or you have any questions, just reply to this email.\n\nThanks,\n{senderName}\nPremier Clean & Seal",
    },
    {
      step: 3,
      kind: "EMAIL",
      enabled: false,
      offsetDays: 14,
      subject: "Your quote {quoteNumber} is valid until {expiry}",
      body:
        "Hi {name},\n\nA last quick note about our quote {quoteNumber} for {total} -- it's valid until {expiry}. If you'd like to go ahead, you can accept it here:\n{link}\n\nIf the timing isn't right or you've gone another way, no problem at all -- thanks for considering us.\n\n{senderName}\nPremier Clean & Seal",
    },
  ];
}

/** A stored JSON value back to three well-formed steps; anything missing or malformed falls back to that step's default. */
export function normaliseQuoteFollowUpSteps(value: unknown): QuoteFollowUpStep[] {
  const defaults = defaultQuoteFollowUpSteps();
  const arr = Array.isArray(value) ? value : [];
  return defaults.map((d) => {
    const raw = arr.find((x) => x && typeof x === "object" && (x as { step?: unknown }).step === d.step) as Partial<QuoteFollowUpStep> | undefined;
    if (!raw) return d;
    const offset = Number(raw.offsetDays);
    return {
      step: d.step,
      kind: d.kind,
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : d.enabled,
      offsetDays: Number.isInteger(offset) && offset >= 1 && offset <= 60 ? offset : d.offsetDays,
      subject: typeof raw.subject === "string" && raw.subject.trim() ? raw.subject : d.subject,
      body: typeof raw.body === "string" && raw.body.trim() ? raw.body : d.body,
    };
  });
}

/** "YYYY-MM-DD" date strings compare correctly as strings. */
type Ymd = string;

export type QuoteFollowUpState = {
  /** Quote status as stored. */
  status: string;
  deleted: boolean;
  /** expiresAt has passed (displayStatus EXPIRED) or status EXPIRED. */
  expired: boolean;
  enquiryRejected: boolean;
  /** UK date the quote was first sent; null = never sent (or sent before sentAt existed and no history). */
  sentDate: Ymd | null;
  snoozedUntil: Ymd | null;
  hasEmail: boolean;
  unsubscribed: boolean;
  /** Steps with a successful log row. */
  ranSteps: number[];
  /** A step ran (successfully) for this quote today (UK). */
  ranToday: boolean;
};

export type StopReason = "NOT_SENT" | "APPROVED" | "REJECTED" | "EXPIRED" | "DELETED" | "ENQUIRY_REJECTED" | "SNOOZED" | "RAN_TODAY";

export const stopReasonLabels: Record<StopReason, string> = {
  NOT_SENT: "Not sent yet",
  APPROVED: "Quote approved",
  REJECTED: "Quote lost",
  EXPIRED: "Quote expired",
  DELETED: "Quote deleted",
  ENQUIRY_REJECTED: "Enquiry rejected",
  SNOOZED: "Snoozed",
  RAN_TODAY: "Already followed up today",
};

/** Why nothing at all should run for this quote, or null if follow-ups are live. Order matters: the most final reason wins. */
export function quoteStopReason(s: QuoteFollowUpState, today: Ymd): StopReason | null {
  if (s.deleted) return "DELETED";
  if (s.status === "APPROVED") return "APPROVED";
  if (s.status === "REJECTED") return "REJECTED";
  if (s.status === "EXPIRED" || s.expired) return "EXPIRED";
  if (s.enquiryRejected) return "ENQUIRY_REJECTED";
  if (s.status === "DRAFT" || !s.sentDate) return "NOT_SENT";
  if (s.snoozedUntil && s.snoozedUntil > today) return "SNOOZED";
  if (s.ranToday) return "RAN_TODAY";
  return null;
}

/** Why one email step can't go to this customer (call steps are never blocked by this). */
export function emailBlockReason(s: Pick<QuoteFollowUpState, "hasEmail" | "unsubscribed">): "NO_EMAIL" | "UNSUBSCRIBED" | null {
  if (s.unsubscribed) return "UNSUBSCRIBED";
  if (!s.hasEmail) return "NO_EMAIL";
  return null;
}

export type StepPlan = {
  step: QuoteFollowUpStep;
  /** The UK date it falls on (sent date + offset working days), or null if the quote hasn't been sent. */
  dueDate: Ymd | null;
  state: "DONE" | "DUE" | "UPCOMING" | "OFF" | "BLOCKED";
  blockReason?: "NO_EMAIL" | "UNSUBSCRIBED";
};

/**
 * Every step's place in the schedule, for the quote page's timeline and the
 * run. `dueDates` maps step number -> UK date (worked out by the caller with
 * addWorkingDays from the sent date).
 */
export function planQuoteFollowUps(s: QuoteFollowUpState, steps: QuoteFollowUpStep[], dueDates: Record<number, Ymd | null>, today: Ymd): StepPlan[] {
  return [...steps]
    .sort((a, b) => a.step - b.step)
    .map((step) => {
      const dueDate = dueDates[step.step] ?? null;
      if (s.ranSteps.includes(step.step)) return { step, dueDate, state: "DONE" as const };
      if (!step.enabled) return { step, dueDate, state: "OFF" as const };
      if (step.kind === "EMAIL") {
        const block = emailBlockReason(s);
        if (block) return { step, dueDate, state: "BLOCKED" as const, blockReason: block };
      }
      if (dueDate && dueDate <= today) return { step, dueDate, state: "DUE" as const };
      return { step, dueDate, state: "UPCOMING" as const };
    });
}

/**
 * The one step the daily run should do today, or null. At most one action
 * per quote per day; when the run missed days and several are due, the
 * EARLIEST runs first (a call before an email) and the next one follows on
 * a later day. Disabled, already-run and blocked email steps are passed over.
 */
export function nextQuoteFollowUpStep(s: QuoteFollowUpState, steps: QuoteFollowUpStep[], dueDates: Record<number, Ymd | null>, today: Ymd): QuoteFollowUpStep | null {
  if (quoteStopReason(s, today)) return null;
  const due = planQuoteFollowUps(s, steps, dueDates, today).filter((p) => p.state === "DUE");
  return due.length ? due[0].step : null;
}

/**
 * "Send follow-up now": the next step that hasn't run, ignoring its date and
 * the snooze / one-a-day rules (it's an explicit staff action), but never
 * on a quote that is finished, and never an email the customer can't get.
 * Disabled steps are still offered -- pressing the button is the owner's
 * say-so for this one quote.
 */
export function manualQuoteFollowUpStep(s: QuoteFollowUpState, steps: QuoteFollowUpStep[]): QuoteFollowUpStep | null {
  const stop = quoteStopReason({ ...s, snoozedUntil: null, ranToday: false }, "0000-00-00");
  if (stop) return null;
  const block = emailBlockReason(s);
  return [...steps].sort((a, b) => a.step - b.step).find((st) => !s.ranSteps.includes(st.step) && !(st.kind === "EMAIL" && block)) ?? null;
}

/** Whole days between two UK dates (b - a). */
export function daysBetweenYmd(a: Ymd, b: Ymd): number {
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);
}

/** "viewed 2 days ago" / "viewed today" / "not opened yet" -- for the call reminder's title and the quote page. */
export function viewedPhrase(viewedDate: Ymd | null, today: Ymd): string {
  if (!viewedDate) return "not opened yet";
  const n = daysBetweenYmd(viewedDate, today);
  if (n <= 0) return "viewed today";
  if (n === 1) return "viewed yesterday";
  return `viewed ${n} days ago`;
}

/** The CALL step's follow-up title. */
export function callFollowUpTitle(customerName: string, quoteNumber: string, totalText: string, viewedDate: Ymd | null, today: Ymd): string {
  return `Call ${customerName} about quote ${quoteNumber} (${totalText}) — ${viewedPhrase(viewedDate, today)}`;
}

/** {key} tokens; an unknown key is left visible so a typo shows up in the preview. */
export function renderQuoteTemplate(template: string, data: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in data ? data[key] : match));
}

/** For the quotes list "Awaiting reply" filter: sent or viewed, not expired. */
export function isAwaitingReply(status: string, expired: boolean): boolean {
  return (status === "SENT" || status === "VIEWED") && !expired;
}
