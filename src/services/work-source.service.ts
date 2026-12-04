import type { Prisma, Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { dateToUkWallTime } from "@/lib/crew-booking";
import {
  followUpEffect,
  groupStats,
  lostReasonBreakdown,
  statsFor,
  unknownShare,
  workPeriodRange,
  type FollowUpEffect,
  type LostReasonRow,
  type WorkEnquiry,
  type WorkPeriod,
  type WorkQuote,
  type WorkStats,
} from "@/lib/work-source-math";

// Phase 4A -- loads enquiries with their quotes and jobs as the plain inputs
// the pure src/lib/work-source-math.ts aggregates. Shared by the partner
// pages (section 3) and the "Where work comes from" report (section 6).

export type LoadedWorkEnquiry = WorkEnquiry & { sector: Sector; leadSourceId: string | null; referralPartnerId: string | null };

export const workQuoteSelect = {
  id: true, status: true, total: true, deletedAt: true, lostReason: true,
  job: { select: { status: true, price: true, deletedAt: true } },
  followUps: { where: { kind: "CALL", completedAt: { not: null }, deletedAt: null }, select: { id: true }, take: 1 },
} satisfies Prisma.QuoteSelect;

type QuoteRow = Prisma.QuoteGetPayload<{ select: typeof workQuoteSelect }>;

export function toWorkQuote(q: QuoteRow): WorkQuote {
  return {
    id: q.id,
    status: q.status,
    total: Number(q.total),
    deleted: q.deletedAt != null,
    lostReason: q.lostReason,
    hadFollowUpCall: q.followUps.length > 0,
    job: q.job && !q.job.deletedAt ? { status: q.job.status, price: Number(q.job.price) } : null,
  };
}

export async function loadWorkEnquiries(where: Prisma.EnquiryWhereInput): Promise<LoadedWorkEnquiry[]> {
  const rows = await db.enquiry.findMany({
    where: { organisationId: ORG_ID, ...where },
    select: { id: true, createdAt: true, sector: true, leadSourceId: true, referralPartnerId: true, quotes: { select: workQuoteSelect } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((e) => ({
    id: e.id,
    createdAt: e.createdAt,
    sector: e.sector,
    leadSourceId: e.leadSourceId,
    referralPartnerId: e.referralPartnerId,
    sourceKey: e.leadSourceId,
    partnerKey: e.referralPartnerId,
    quotes: e.quotes.map(toWorkQuote),
  }));
}

// ---------------------------------------------------------------------------
// Section 6 -- the "Where work comes from" report (Insights) and its compact
// dashboard card. Enquiries are counted by when they came in; each row
// follows those enquiries through to quotes and jobs. Lost reasons and the
// follow-up indication cover every quote created in the period (whether or
// not it came from an enquiry).
// ---------------------------------------------------------------------------

export type WorkSourceRow = { key: string | null; name: string; kind: string | null; stats: WorkStats };
export type WorkSourceReport = {
  period: WorkPeriod;
  from: string | null;
  to: string;
  totals: WorkStats;
  bySource: WorkSourceRow[];
  byPartner: WorkSourceRow[];
  unknown: { unknown: number; total: number; percent: number | null };
  lost: LostReasonRow[];
  followUp: FollowUpEffect;
  /** Quotes created in the period that didn't come from an enquiry (so aren't in the source tables). */
  directQuotes: { sent: number; won: number; approvedValue: number };
};

function ukMidnight(ymd: string): Date {
  // Close enough for a report: midnight UK time, allowing for BST.
  const d = new Date(`${ymd}T00:00:00Z`);
  const ukHour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(d));
  return new Date(d.getTime() - ukHour * 3_600_000);
}

export async function getWorkSourceReport(period: WorkPeriod, sector?: Sector): Promise<WorkSourceReport> {
  const today = dateToUkWallTime(new Date()).date;
  const { from, to } = workPeriodRange(period, today);
  const createdAt = from ? { gte: ukMidnight(from) } : undefined;
  const [enquiries, sources, partners, quoteRows] = await Promise.all([
    loadWorkEnquiries({ ...(createdAt ? { createdAt } : {}), ...(sector ? { sector } : {}) }),
    db.leadSource.findMany({ where: { organisationId: ORG_ID }, select: { id: true, name: true, kind: true } }),
    db.referralPartner.findMany({ where: { organisationId: ORG_ID }, select: { id: true, name: true, company: true, deletedAt: true } }),
    db.quote.findMany({
      where: { organisationId: ORG_ID, ...(createdAt ? { createdAt } : {}), ...(sector ? { sector } : {}), customer: { deletedAt: null } },
      select: { ...workQuoteSelect, enquiryId: true },
    }),
  ]);
  const quotes = quoteRows.map((q) => ({ ...toWorkQuote(q), enquiryId: q.enquiryId }));
  const sourceGroups = groupStats(enquiries, (e) => e.sourceKey);
  const partnerGroups = groupStats(enquiries.filter((e) => e.partnerKey), (e) => e.partnerKey);
  const direct = quotes.filter((q) => !q.enquiryId);
  const directStats = statsFor([{ id: "direct", createdAt: new Date(0), sourceKey: null, partnerKey: null, quotes: direct }]);
  return {
    period,
    from,
    to,
    totals: statsFor(enquiries),
    bySource: sourceGroups.map((g) => {
      const s = sources.find((x) => x.id === g.key);
      return { key: g.key, name: s?.name ?? "Unknown source", kind: s?.kind ?? null, stats: g.stats };
    }),
    byPartner: partnerGroups.map((g) => {
      const p = partners.find((x) => x.id === g.key);
      return { key: g.key, name: p ? `${p.name}${p.company ? ` (${p.company})` : ""}${p.deletedAt ? " -- deleted" : ""}` : "Unknown partner", kind: null, stats: g.stats };
    }),
    unknown: unknownShare(sourceGroups),
    lost: lostReasonBreakdown(quotes),
    followUp: followUpEffect(quotes),
    directQuotes: { sent: directStats.quotesSent, won: directStats.quotesWon, approvedValue: directStats.approvedValue },
  };
}
