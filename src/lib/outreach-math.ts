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

// ---------------------------------------------------------------------------
// Section 5 -- the outreach funnel, by prospect type, days to won, tenders.
// ---------------------------------------------------------------------------

/**
 * One prospect as the funnel sees it. `stagesReached` = every stage it was
 * ever moved to (stage-change rows) plus where it is now; `quotes` = the
 * quotes on enquiries made from it, already judged sent / won by the
 * work-source rules (src/lib/work-source-math.ts).
 */
export type FunnelProspect = {
  id: string;
  type: string;
  firstContact: Ymd | null;
  stagesReached: ProspectStage[];
  /** First date it was moved to WON, if ever. */
  wonDate: Ymd | null;
  hadConversation: boolean;
  hadSiteVisit: boolean;
  quotes: Array<{ sent: boolean; won: boolean; total: number }>;
  estimatedAnnualValue: number | null;
};

export const funnelSteps = ["contacted", "conversation", "siteVisit", "quoted", "won"] as const;
export type FunnelStep = (typeof funnelSteps)[number];
export const funnelStepLabels: Record<FunnelStep, string> = { contacted: "Contacted", conversation: "In conversation", siteVisit: "Site visit", quoted: "Quoted", won: "Won" };

const stageRank: Partial<Record<ProspectStage, number>> = { CONTACTED: 0, IN_CONVERSATION: 1, SITE_VISIT: 2, QUOTED: 3, WON: 4 };

/**
 * How far a prospect got: 0 contacted ... 4 won. Counts the furthest of:
 * any stage it was moved to (so a prospect later marked lost still counts
 * for the visit it had), a conversation logged (1), a site visit logged
 * (2), a quote sent from its enquiry (3), a quote won (4).
 */
export function furthestStep(p: FunnelProspect): number {
  let r = 0;
  for (const s of p.stagesReached) r = Math.max(r, stageRank[s] ?? 0);
  if (p.hadConversation) r = Math.max(r, 1);
  if (p.hadSiteVisit) r = Math.max(r, 2);
  if (p.quotes.some((q) => q.sent)) r = Math.max(r, 3);
  if (p.quotes.some((q) => q.won)) r = 4;
  return r;
}

export type Funnel = {
  counts: Record<FunnelStep, number>;
  /** Each step as a % of the step before (null when the step before is 0). */
  stepRates: Record<FunnelStep, number | null>;
  /** Won as a % of contacted. */
  overallRate: number | null;
  /** Won quotes' totals, plus the estimated annual value of prospects marked won with no won quote. */
  valueWon: number;
  valueWonEstimated: number;
  /** Average whole days from first contact to being marked won (prospects with both dates). */
  avgDaysToWon: number | null;
  avgDaysToWonCount: number;
};

const pctOf = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The funnel for prospects FIRST CONTACTED in the range (a cohort): each is
 * counted at every step up to the furthest it has reached so far, so the
 * steps only ever narrow. Prospects never contacted are not in it.
 */
export function outreachFunnel(prospects: FunnelProspect[], range: { from: Ymd | null; to: Ymd }): Funnel {
  const cohort = prospects.filter((p) => p.firstContact != null && (range.from == null || p.firstContact >= range.from) && p.firstContact <= range.to);
  const counts = { contacted: 0, conversation: 0, siteVisit: 0, quoted: 0, won: 0 } as Record<FunnelStep, number>;
  let valueWon = 0, valueWonEstimated = 0, daysTotal = 0, daysN = 0;
  for (const p of cohort) {
    const f = furthestStep(p);
    funnelSteps.forEach((s, i) => { if (f >= i) counts[s]++; });
    if (f === 4) {
      const won = p.quotes.filter((q) => q.won).reduce((n, q) => n + q.total, 0);
      if (won > 0) valueWon += won;
      else if (p.estimatedAnnualValue != null) valueWonEstimated += p.estimatedAnnualValue;
      if (p.wonDate && p.firstContact) {
        const d = Math.round((Date.parse(`${p.wonDate}T12:00:00Z`) - Date.parse(`${p.firstContact}T12:00:00Z`)) / 86_400_000);
        if (d >= 0) { daysTotal += d; daysN++; }
      }
    }
  }
  const stepRates = {} as Record<FunnelStep, number | null>;
  funnelSteps.forEach((s, i) => { stepRates[s] = i === 0 ? null : pctOf(counts[s], counts[funnelSteps[i - 1]]); });
  return {
    counts,
    stepRates,
    overallRate: pctOf(counts.won, counts.contacted),
    valueWon: r2(valueWon + valueWonEstimated),
    valueWonEstimated: r2(valueWonEstimated),
    avgDaysToWon: daysN ? Math.round((daysTotal / daysN) * 10) / 10 : null,
    avgDaysToWonCount: daysN,
  };
}

/** The same funnel per prospect type, biggest cohort first (types with nobody contacted left out). */
export function funnelByType(prospects: FunnelProspect[], range: { from: Ymd | null; to: Ymd }): Array<{ type: string; funnel: Funnel }> {
  const types = Array.from(new Set(prospects.map((p) => p.type)));
  return types
    .map((type) => ({ type, funnel: outreachFunnel(prospects.filter((p) => p.type === type), range) }))
    .filter((r) => r.funnel.counts.contacted > 0)
    .sort((a, b) => b.funnel.counts.contacted - a.funnel.counts.contacted || b.funnel.counts.won - a.funnel.counts.won);
}

export type TenderLite = { submittedDate: Ymd | null; dueDate: Ymd | null; won: boolean; lost: boolean; wonValue: number };
export type TenderStats = { submitted: number; won: number; lost: number; pending: number; winRate: number | null; value: number; missed: number };

/**
 * Tenders SUBMITTED in the range: how many, won (a won quote or the enquiry
 * accepted / booked / done), lost (rejected or every quote declined),
 * still pending; win rate = won / (won + lost) -- decided ones only, so
 * tenders still waiting don't drag it down. Value = won quotes' totals.
 * Missed = due in the range, never submitted, and the deadline has passed.
 */
export function tenderStats(tenders: TenderLite[], range: { from: Ymd | null; to: Ymd }, today: Ymd): TenderStats {
  const inRange = (d: Ymd | null) => d != null && (range.from == null || d >= range.from) && d <= range.to;
  const sub = tenders.filter((t) => inRange(t.submittedDate));
  const won = sub.filter((t) => t.won);
  const lost = sub.filter((t) => !t.won && t.lost);
  return {
    submitted: sub.length,
    won: won.length,
    lost: lost.length,
    pending: sub.length - won.length - lost.length,
    winRate: pctOf(won.length, won.length + lost.length),
    value: r2(won.reduce((n, t) => n + t.wonValue, 0)),
    missed: tenders.filter((t) => t.submittedDate == null && inRange(t.dueDate) && (t.dueDate as Ymd) < today).length,
  };
}
