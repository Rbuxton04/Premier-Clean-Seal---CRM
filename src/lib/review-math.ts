// Phase 4A, section 5 -- Google review request rules. Pure (no DB, no Next,
// no imports): used by the daily cron, "Send review request now", the job
// page, Settings -> Reviews and the Marketing page, and proven by
// scripts/check-review-requests.mjs.
//
// Deliberately NO rating filter: every eligible customer gets the same
// request and the link goes straight to the review site. Asking "how did we
// do?" first and only sending happy customers on (review gating) is against
// Google's rules -- the job's satisfaction rating is never consulted here.

type Ymd = string;

export const REVIEW_REMINDER_AFTER_DAYS = 7;
export const REVIEW_CUSTOMER_GAP_MONTHS = 12;
export const REVIEW_PLACEHOLDERS = ["name", "firstName", "link"] as const;

export const defaultReviewEmailSubject = "Would you leave us a Google review?";
export const defaultReviewEmailBody =
  "Hi {firstName},\n\nThank you for choosing Premier Clean & Seal. If you have a minute, we'd really appreciate a Google review -- it helps other local people find us:\n{link}\n\nThank you,\nPremier Clean & Seal";
export const defaultReviewSmsBody = "Hi {firstName}, thanks for choosing Premier Clean & Seal. Would you leave us a quick Google review? {link} Reply STOP to opt out.";

/** An https:// address with a real host -- what Settings -> Reviews accepts as the review link. */
export function isValidReviewLink(value: string): boolean {
  try {
    const u = new URL(value.trim());
    return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** A UK mobile number (07..., +447..., 00447...), ignoring spaces and punctuation. */
export function isUkMobile(phone: string | null | undefined): boolean {
  if (!phone) return false;
  const digits = phone.replace(/[^\d+]/g, "");
  return /^(?:07\d{9}|\+447\d{9}|00447\d{9})$/.test(digits);
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function addCalendarDays(d: Ymd, n: number): Ymd {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export type ReviewChannels = { email: boolean; sms: boolean };

/**
 * Which channels a request would use: email when the customer has one and
 * hasn't unsubscribed; SMS as well when SMS is set up, there's an SMS
 * template, the customer has a UK mobile and hasn't texted STOP.
 */
export function reviewChannels(c: { email: string | null; phone: string | null; unsubscribed: boolean; smsStopped: boolean }, sms: { configured: boolean; hasTemplate: boolean }): ReviewChannels {
  return {
    email: Boolean(c.email) && !c.unsubscribed,
    sms: sms.configured && sms.hasTemplate && isUkMobile(c.phone) && !c.unsubscribed && !c.smsStopped,
  };
}

export function channelLabel(ch: ReviewChannels): "EMAIL" | "SMS" | "BOTH" | null {
  if (ch.email && ch.sms) return "BOTH";
  if (ch.email) return "EMAIL";
  if (ch.sms) return "SMS";
  return null;
}

export type ReviewCandidate = {
  jobStatus: string;
  jobDeleted: boolean;
  /** UK date the job was completed. */
  completedDate: Ymd | null;
  /** When review requests were (last) switched on for the job's sector; null = off. */
  sectorEnabledAt: Date | null;
  completedAt: Date | null;
  customerDeleted: boolean;
  channels: ReviewChannels;
  /** This job already has a request. */
  alreadyRequested: boolean;
  /** UK date of the most recent request to this customer (any job), or null. */
  lastRequestToCustomer: Ymd | null;
};

export type ReviewSkipReason =
  | "OFF"
  | "NOT_COMPLETED"
  | "BEFORE_SWITCHED_ON"
  | "TOO_SOON"
  | "ALREADY_SENT"
  | "ASKED_RECENTLY"
  | "NO_CONTACT"
  | "DELETED";

export const reviewSkipLabels: Record<ReviewSkipReason, string> = {
  OFF: "Review requests are off for this sector",
  NOT_COMPLETED: "Job isn't completed",
  BEFORE_SWITCHED_ON: "Completed before review requests were switched on",
  TOO_SOON: "Not due yet",
  ALREADY_SENT: "Already sent for this job",
  ASKED_RECENTLY: "Customer was asked in the last 12 months",
  NO_CONTACT: "No email (or usable mobile), or the customer has unsubscribed",
  DELETED: "Job or customer deleted",
};

/**
 * Whether the daily run should send a request for this job today, or why
 * not. Eligible: completed, in a sector that's switched on, completed after
 * it was switched on, at least `delayDays` calendar days ago, no request for
 * this job yet, none to this customer in the last 12 months, and a channel
 * the customer can be reached on. `manual` (the job page button) skips the
 * switched-on, timing and 12-month checks -- it's an explicit staff action --
 * but never sends twice for a job or to someone who can't be reached.
 */
export function reviewEligibility(c: ReviewCandidate, today: Ymd, delayDays: number, manual = false): ReviewSkipReason | null {
  if (c.jobDeleted || c.customerDeleted) return "DELETED";
  if (c.alreadyRequested) return "ALREADY_SENT";
  if (c.jobStatus !== "COMPLETED" || !c.completedDate) return "NOT_COMPLETED";
  if (!c.channels.email && !c.channels.sms) return "NO_CONTACT";
  if (manual) return null;
  if (!c.sectorEnabledAt) return "OFF";
  if (!c.completedAt || c.completedAt < c.sectorEnabledAt) return "BEFORE_SWITCHED_ON";
  if (addCalendarDays(c.completedDate, delayDays) > today) return "TOO_SOON";
  if (c.lastRequestToCustomer && c.lastRequestToCustomer > addCalendarDays(today, -365)) return "ASKED_RECENTLY";
  return null;
}

/** The single reminder: switched on, not clicked, not already reminded, sent at least 7 days ago, and the customer still reachable. */
export function reminderDue(r: { sentDate: Ymd; clicked: boolean; reminded: boolean }, today: Ymd, enabled: boolean, reachable: boolean): boolean {
  return enabled && reachable && !r.clicked && !r.reminded && addCalendarDays(r.sentDate, REVIEW_REMINDER_AFTER_DAYS) <= today;
}

export function renderReviewTemplate(template: string, data: { name: string; link: string }): string {
  const map: Record<string, string> = { name: data.name, firstName: firstName(data.name), link: data.link };
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in map ? map[k] : m));
}

export type ReviewStatRow = { sector: string; sent: number; clicked: number; clickRate: number | null };

/** Marketing page: requests sent in the period, how many were clicked, click rate -- per sector plus "ALL". */
export function reviewStats(requests: Array<{ sector: string; clicked: boolean }>): ReviewStatRow[] {
  const row = (sector: string, rs: typeof requests): ReviewStatRow => {
    const clicked = rs.filter((r) => r.clicked).length;
    return { sector, sent: rs.length, clicked, clickRate: rs.length ? Math.round((clicked / rs.length) * 1000) / 10 : null };
  };
  return [row("ALL", requests), row("DOMESTIC", requests.filter((r) => r.sector === "DOMESTIC")), row("COMMERCIAL", requests.filter((r) => r.sector === "COMMERCIAL"))];
}
