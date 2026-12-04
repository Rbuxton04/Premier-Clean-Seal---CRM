// Phase 4A, sections 3 and 6 -- "where work comes from": per lead source and
// per referral partner, how many enquiries became sent quotes, won quotes
// and completed jobs, and what they were worth; plus the lost-reason
// breakdown and the quote follow-up indication. Pure (no DB, no Next, no
// imports) and proven by scripts/check-work-source-math.mjs.
//
// Definitions (the same everywhere these figures appear):
// - a quote is SENT when it isn't deleted and isn't a draft;
// - a sent quote is WON when it is APPROVED or has a job that isn't cancelled;
// - win rate = won / sent (null with nothing sent);
// - approved value = the won quotes' totals (as quoted, inc. VAT if any);
// - completed value = the price of the completed jobs from those quotes;
// - average job value = completed value / completed jobs.

export type WorkJob = { status: string; price: number };

export type WorkQuote = {
  id: string;
  status: string;
  total: number;
  deleted: boolean;
  lostReason: string | null;
  /** A follow-up call was logged (a CALL follow-up on the quote was completed). */
  hadFollowUpCall: boolean;
  job: WorkJob | null;
};

export type WorkEnquiry = {
  id: string;
  createdAt: Date;
  sourceKey: string | null;
  partnerKey: string | null;
  quotes: WorkQuote[];
};

export type WorkStats = {
  enquiries: number;
  quotesSent: number;
  quotesWon: number;
  winRate: number | null;
  approvedValue: number;
  jobsWon: number;
  completedJobs: number;
  completedValue: number;
  avgJobValue: number | null;
  lastEnquiryAt: Date | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function isSent(q: WorkQuote): boolean {
  return !q.deleted && q.status !== "DRAFT";
}

export function isWon(q: WorkQuote): boolean {
  return isSent(q) && (q.status === "APPROVED" || (q.job != null && q.job.status !== "CANCELLED"));
}

export function rate(won: number, sent: number): number | null {
  return sent > 0 ? Math.round((won / sent) * 1000) / 10 : null;
}

export function statsFor(enquiries: WorkEnquiry[]): WorkStats {
  let quotesSent = 0, quotesWon = 0, approvedValue = 0, jobsWon = 0, completedJobs = 0, completedValue = 0;
  let last: Date | null = null;
  for (const e of enquiries) {
    if (!last || e.createdAt > last) last = e.createdAt;
    for (const q of e.quotes) {
      if (!isSent(q)) continue;
      quotesSent++;
      if (!isWon(q)) continue;
      quotesWon++;
      approvedValue += q.total;
      if (q.job && q.job.status !== "CANCELLED") jobsWon++;
      if (q.job && q.job.status === "COMPLETED") {
        completedJobs++;
        completedValue += q.job.price;
      }
    }
  }
  return {
    enquiries: enquiries.length,
    quotesSent,
    quotesWon,
    winRate: rate(quotesWon, quotesSent),
    approvedValue: r2(approvedValue),
    jobsWon,
    completedJobs,
    completedValue: r2(completedValue),
    avgJobValue: completedJobs > 0 ? r2(completedValue / completedJobs) : null,
    lastEnquiryAt: last,
  };
}

/** Stats per key (null = "Unknown"), biggest completed value first, then most enquiries. */
export function groupStats(enquiries: WorkEnquiry[], keyOf: (e: WorkEnquiry) => string | null): Array<{ key: string | null; stats: WorkStats }> {
  const groups = new Map<string | null, WorkEnquiry[]>();
  for (const e of enquiries) {
    const k = keyOf(e);
    const list = groups.get(k);
    if (list) list.push(e);
    else groups.set(k, [e]);
  }
  return Array.from(groups.entries())
    .map(([key, list]) => ({ key, stats: statsFor(list) }))
    .sort((a, b) => b.stats.completedValue - a.stats.completedValue || b.stats.approvedValue - a.stats.approvedValue || b.stats.enquiries - a.stats.enquiries);
}

export type LostReasonRow = { reason: string; count: number; value: number };

/** Rejected (lost) quotes by reason; a rejected quote with no reason recorded counts as "NOT_RECORDED". */
export function lostReasonBreakdown(quotes: WorkQuote[]): LostReasonRow[] {
  const m = new Map<string, LostReasonRow>();
  for (const q of quotes) {
    if (q.deleted || q.status !== "REJECTED") continue;
    const reason = q.lostReason ?? "NOT_RECORDED";
    const row = m.get(reason) ?? { reason, count: 0, value: 0 };
    row.count++;
    row.value = r2(row.value + q.total);
    m.set(reason, row);
  }
  return Array.from(m.values()).sort((a, b) => b.count - a.count || b.value - a.value);
}

export type FollowUpEffect = {
  withCall: { sent: number; won: number; winRate: number | null };
  withoutCall: { sent: number; won: number; winRate: number | null };
};

/**
 * Win rate of sent quotes that had a follow-up call logged vs those that
 * didn't. An INDICATION only -- the quotes that got a call may differ in
 * other ways (bigger jobs, warmer customers), so this is not proof.
 */
export function followUpEffect(quotes: WorkQuote[]): FollowUpEffect {
  const w = { sent: 0, won: 0 };
  const wo = { sent: 0, won: 0 };
  for (const q of quotes) {
    if (!isSent(q)) continue;
    const bucket = q.hadFollowUpCall ? w : wo;
    bucket.sent++;
    if (isWon(q)) bucket.won++;
  }
  return { withCall: { ...w, winRate: rate(w.won, w.sent) }, withoutCall: { ...wo, winRate: rate(wo.won, wo.sent) } };
}

// ---------------------------------------------------------------------------
// Section 6 -- the report's period presets.
// ---------------------------------------------------------------------------

export const workPeriods = ["90d", "6m", "12m", "ytd", "all"] as const;
export type WorkPeriod = (typeof workPeriods)[number];
export const workPeriodLabels: Record<WorkPeriod, string> = {
  "90d": "Last 90 days",
  "6m": "Last 6 months",
  "12m": "Last 12 months",
  ytd: "This year",
  all: "All time",
};

/** UK calendar dates: `from` inclusive (null = no start), `to` = today. */
export function workPeriodRange(period: WorkPeriod, today: string): { from: string | null; to: string } {
  const [y, m, d] = today.split("-").map(Number);
  const iso = (dt: Date) => dt.toISOString().slice(0, 10);
  const monthsBack = (n: number) => {
    // Same day n months earlier, clamped to the month's last day (31 Aug - 6m = 28/29 Feb).
    const target = new Date(Date.UTC(y, m - 1 - n, 1));
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    return iso(new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last))));
  };
  switch (period) {
    case "90d":
      return { from: iso(new Date(Date.UTC(y, m - 1, d - 89))), to: today };
    case "6m":
      return { from: monthsBack(6), to: today };
    case "12m":
      return { from: monthsBack(12), to: today };
    case "ytd":
      return { from: `${y}-01-01`, to: today };
    case "all":
      return { from: null, to: today };
  }
}

/** Share of enquiries with no source recorded -- shown so the owner knows how complete the picture is. */
export function unknownShare(groups: Array<{ key: string | null; stats: WorkStats }>): { unknown: number; total: number; percent: number | null } {
  const total = groups.reduce((n, g) => n + g.stats.enquiries, 0);
  const unknown = groups.find((g) => g.key === null)?.stats.enquiries ?? 0;
  return { unknown, total, percent: total ? Math.round((unknown / total) * 1000) / 10 : null };
}
