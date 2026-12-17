import type { Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { dateToUkWallTime } from "@/lib/crew-booking";
import {
  CONVERSATION_OUTCOMES, addDaysYmd, funnelByType, outreachFunnel, targetProgress, tenderStats, weekRange, weeklyOutreachStats,
  type Funnel, type FunnelProspect, type OutreachActivityLite, type TargetProgress, type TenderLite, type TenderStats, type WeeklyOutreachStats,
} from "@/lib/outreach-math";
import { isContactActivity } from "@/lib/outreach-rules";
import { isSent, isWon, workPeriodRange, type WorkPeriod } from "@/lib/work-source-math";
import { toWorkQuote, workQuoteSelect } from "@/services/work-source.service";
import { normaliseWeeklyTargets } from "@/lib/outreach-templates";
import { ukToday } from "@/services/follow-up.service";

// Phase 4B -- outreach figures (dashboard card, Monday report; section 5 adds
// the Insights funnel). Counting rules live in src/lib/outreach-math.ts.
// Deliberately not sector-filtered: every prospect is commercial work.

export type WeeklyOutreach = { range: { start: string; end: string }; stats: WeeklyOutreachStats; progress: TargetProgress[]; hasTargets: boolean; anyProspects: boolean };

/** UTC instants that safely cover a UK date range (filtered to exact UK dates afterwards). */
function coverRange(range: { start: string; end: string }) {
  return { gte: new Date(`${addDaysYmd(range.start, -1)}T00:00:00Z`), lt: new Date(`${addDaysYmd(range.end, 2)}T00:00:00Z`) };
}

export async function loadOutreachActivities(range: { start: string; end: string }): Promise<OutreachActivityLite[]> {
  const rows = await db.prospectActivity.findMany({
    where: { occurredAt: coverRange(range), prospect: { organisationId: ORG_ID, deletedAt: null } },
    select: { prospectId: true, kind: true, outcome: true, toStage: true, occurredAt: true },
    orderBy: { occurredAt: "asc" },
  });
  return rows.map((r) => ({ prospectId: r.prospectId, kind: r.kind, outcome: r.outcome, toStage: r.toStage, date: dateToUkWallTime(r.occurredAt).date }));
}

export async function loadProspectEnquiries(range: { start: string; end: string }): Promise<Array<{ prospectId: string; date: string }>> {
  const rows = await db.enquiry.findMany({
    where: { organisationId: ORG_ID, prospectId: { not: null }, createdAt: coverRange(range) },
    select: { prospectId: true, createdAt: true },
  });
  return rows.map((r) => ({ prospectId: r.prospectId as string, date: dateToUkWallTime(r.createdAt).date }));
}

/** "Outreach this week" (offset 0) or last week (offset -1). Overdue follow-ups are as of today either way. */
export async function getWeeklyOutreach(offset = 0): Promise<WeeklyOutreach> {
  const today = ukToday();
  const range = weekRange(today, offset);
  const [activities, enquiries, overdue, org, anyProspects] = await Promise.all([
    loadOutreachActivities(range),
    loadProspectEnquiries(range),
    db.followUp.count({ where: { organisationId: ORG_ID, prospectId: { not: null }, completedAt: null, deletedAt: null, dueDate: { lt: new Date(`${today}T00:00:00Z`) }, prospect: { deletedAt: null } } }),
    db.organisation.findUniqueOrThrow({ where: { id: ORG_ID }, select: { outreachWeeklyTargets: true } }),
    db.prospect.count({ where: { organisationId: ORG_ID, deletedAt: null } }).then((n) => n > 0),
  ]);
  const stats = weeklyOutreachStats(activities, enquiries, range, overdue);
  const targets = normaliseWeeklyTargets(org.outreachWeeklyTargets);
  return { range, stats, progress: targetProgress(stats, targets), hasTargets: Object.values(targets).some((v) => v != null), anyProspects };
}

// ---------------------------------------------------------------------------
// Section 5 -- the outreach funnel and tenders on Insights ("Where work comes
// from", same ?wp= period). Counting rules in src/lib/outreach-math.ts.
// ---------------------------------------------------------------------------

export type OutreachReport = {
  range: { from: string | null; to: string };
  funnel: Funnel;
  byType: Array<{ type: string; funnel: Funnel }>;
  tenders: TenderStats;
  anyProspects: boolean;
  anyTenders: boolean;
};

export async function loadFunnelProspects(): Promise<FunnelProspect[]> {
  const rows = await db.prospect.findMany({
    where: { organisationId: ORG_ID, deletedAt: null },
    select: {
      id: true, type: true, stage: true, estimatedAnnualValue: true,
      activities: { select: { kind: true, outcome: true, toStage: true, occurredAt: true }, orderBy: { occurredAt: "asc" } },
      enquiries: { select: { quotes: { select: workQuoteSelect } } },
    },
  });
  return rows.map((p) => {
    let firstContact: string | null = null;
    let wonDate: string | null = null;
    let hadConversation = false;
    let hadSiteVisit = false;
    const stagesReached = new Set([p.stage]);
    for (const a of p.activities) {
      const date = dateToUkWallTime(a.occurredAt).date;
      if (isContactActivity(a.kind) && (firstContact == null || date < firstContact)) firstContact = date;
      if (a.kind === "STAGE_CHANGE" && a.toStage) {
        stagesReached.add(a.toStage);
        if (a.toStage === "WON" && (wonDate == null || date < wonDate)) wonDate = date;
      }
      if ((a.kind === "CALL" && a.outcome && CONVERSATION_OUTCOMES.includes(a.outcome)) || a.kind === "MEETING") hadConversation = true;
      if (a.kind === "SITE_VISIT") hadSiteVisit = true;
    }
    const quotes = p.enquiries.flatMap((e) => e.quotes.map(toWorkQuote)).map((q) => ({ sent: isSent(q), won: isWon(q), total: q.total }));
    return {
      id: p.id, type: p.type, firstContact, stagesReached: Array.from(stagesReached), wonDate, hadConversation, hadSiteVisit, quotes,
      estimatedAnnualValue: p.estimatedAnnualValue != null ? Number(p.estimatedAnnualValue) : null,
    };
  });
}

const WON_ENQUIRY_STAGES = new Set(["ACCEPTED", "BOOKED", "COMPLETED"]);

export async function loadTenders(sector?: Sector): Promise<TenderLite[]> {
  const rows = await db.enquiry.findMany({
    where: { organisationId: ORG_ID, isTender: true, ...(sector ? { sector } : {}) },
    select: { stage: true, tenderSubmittedAt: true, tenderDueAt: true, quotes: { select: workQuoteSelect } },
  });
  return rows.map((e) => {
    const quotes = e.quotes.map(toWorkQuote);
    const wonQuotes = quotes.filter(isWon);
    const sent = quotes.filter(isSent);
    const won = wonQuotes.length > 0 || WON_ENQUIRY_STAGES.has(e.stage);
    const lost = !won && (e.stage === "REJECTED" || (sent.length > 0 && sent.every((q) => q.status === "REJECTED" || q.status === "EXPIRED")));
    return {
      submittedDate: e.tenderSubmittedAt ? dateToUkWallTime(e.tenderSubmittedAt).date : null,
      dueDate: e.tenderDueAt ? dateToUkWallTime(e.tenderDueAt).date : null,
      won,
      lost,
      wonValue: wonQuotes.reduce((n, q) => n + q.total, 0),
    };
  });
}

/**
 * Prospects are all commercial, so the funnel ignores the sector switch
 * (with Domestic chosen the Insights page says so instead); tenders follow
 * it like the rest of the enquiry figures.
 */
export async function getOutreachReport(period: WorkPeriod, sector?: Sector): Promise<OutreachReport> {
  const today = ukToday();
  const range = workPeriodRange(period, today);
  const [prospects, tenders] = await Promise.all([loadFunnelProspects(), loadTenders(sector)]);
  return {
    range,
    funnel: outreachFunnel(prospects, range),
    byType: funnelByType(prospects, range),
    tenders: tenderStats(tenders, range, today),
    anyProspects: prospects.length > 0,
    anyTenders: tenders.length > 0,
  };
}
