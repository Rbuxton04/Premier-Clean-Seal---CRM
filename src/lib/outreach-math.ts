import type { ActivityKindWithStage, Outcome, ProspectStage } from "./outreach-rules";
import type { WeeklyTargets } from "./outreach-templates";

// Phase 4B -- outreach figures. Pure (type imports only): the dashboard
// "Outreach this week" card, the Monday insight report and (section 5) the
// Insights funnel all count the same way. Proven by
// scripts/check-outreach-math.mjs.

type Ymd = string;

const toDate = (ymd: Ymd) => new Date(`${ymd}T12:00:00Z`);
const toYmd = (d: Date) => d.toISOString().slice(0, 10);
export function addDaysYmd(ymd: Ymd, n: number): Ymd {
  const d = toDate(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return toYmd(d);
}

/** Monday-to-Sunday week containing `today`, or the one `offset` weeks before/after. Both ends inclusive. */
export function weekRange(today: Ymd, offset = 0): { start: Ymd; end: Ymd } {
  const dow = toDate(today).getUTCDay(); // 0 = Sunday
  const start = addDaysYmd(today, -((dow + 6) % 7) + offset * 7);
  return { start, end: addDaysYmd(start, 6) };
}

/** A call where someone actually spoke to us (no answer and voicemail don't count). */
export const CONVERSATION_OUTCOMES: readonly Outcome[] = ["SPOKE", "INTERESTED", "CALL_BACK", "SEND_INFO", "BOOKED_VISIT", "NOT_INTERESTED"];

export type OutreachActivityLite = { prospectId: string; kind: ActivityKindWithStage; outcome: Outcome | null; toStage: ProspectStage | null; date: Ymd };

export type WeeklyOutreachStats = {
  emails: number;
  calls: number;
  conversations: number;
  /** Prospects moved to Site visit in the week (a "Booked a visit" call does this, so does a drag). */
  visits: number;
  /** Prospects turned into an enquiry in the week. */
  converted: number;
  overdueFollowUps: number;
};

/**
 *   emails        = EMAIL_SENT activities
 *   calls         = CALL + VOICEMAIL activities (every dial counts)
 *   conversations = calls with a "spoke to someone" outcome, plus meetings
 *   visits        = distinct prospects with a stage change to SITE_VISIT
 *   converted     = distinct prospects with an enquiry created from them
 * all with a UK date inside the range.
 */
export function weeklyOutreachStats(
  activities: OutreachActivityLite[],
  enquiries: Array<{ prospectId: string; date: Ymd }>,
  range: { start: Ymd; end: Ymd },
  overdueFollowUps: number,
): WeeklyOutreachStats {
  const inRange = (d: Ymd) => d >= range.start && d <= range.end;
  const acts = activities.filter((a) => inRange(a.date));
  const visitProspects = new Set(acts.filter((a) => a.kind === "STAGE_CHANGE" && a.toStage === "SITE_VISIT").map((a) => a.prospectId));
  return {
    emails: acts.filter((a) => a.kind === "EMAIL_SENT").length,
    calls: acts.filter((a) => a.kind === "CALL" || a.kind === "VOICEMAIL").length,
    conversations: acts.filter((a) => (a.kind === "CALL" && a.outcome != null && CONVERSATION_OUTCOMES.includes(a.outcome)) || a.kind === "MEETING").length,
    visits: visitProspects.size,
    converted: new Set(enquiries.filter((e) => inRange(e.date)).map((e) => e.prospectId)).size,
    overdueFollowUps,
  };
}

export type TargetProgress = { key: keyof WeeklyTargets; value: number; target: number | null; pct: number | null; met: boolean };

/** Each figure against its target (null target = none set). pct is capped at 100 for the bar. */
export function targetProgress(stats: WeeklyOutreachStats, targets: WeeklyTargets): TargetProgress[] {
  return (["emails", "calls", "conversations", "visits", "converted"] as const).map((key) => {
    const target = targets[key];
    const value = stats[key];
    return { key, value, target, pct: target ? Math.min(100, Math.round((value / target) * 100)) : null, met: target != null && value >= target };
  });
}
