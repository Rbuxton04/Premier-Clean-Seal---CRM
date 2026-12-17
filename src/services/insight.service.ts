import type { Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID, getOrgSettings } from "@/lib/settings";
import { isAiConfigured, getAiProvider } from "@/lib/ai";
import { getCrewWeekStats } from "@/services/crew-metrics.service";
import { getWeeklyOutreach } from "@/services/outreach-report.service";
import type { WeeklyOutreachStats } from "@/lib/outreach-math";
import { formatGBP } from "@/lib/utils";
import {
  topColours,
  topProducts,
  mostProfitableServices,
  avgJobValue,
  repeatCustomerPct,
  technicianPerformance,
  leadConversion,
  revenueByMonth,
} from "@/services/analytics.service";

// ---------------------------------------------------------------------------
// Job health score — a deterministic, explainable stand-in for the fuller
// scoring pass reserved on JobHealthScore. Feeds the "due follow-up" /
// "likely to rebook" quick stats below; no AI involved in computing it.
// ---------------------------------------------------------------------------

const WET_AREAS = ["BATHROOM", "ENSUITE", "KITCHEN"];

export async function computeJobHealthScores(): Promise<void> {
  const org = await getOrgSettings();
  const jobs = await db.job.findMany({
    where: { organisationId: ORG_ID, deletedAt: null, status: "COMPLETED", actualEnd: { not: null } },
    select: {
      id: true,
      actualEnd: true,
      satisfactionRating: true,
      warranty: { select: { endDate: true } },
      materials: { take: 1, select: { applicationArea: true } },
    },
  });

  const now = new Date();
  for (const job of jobs) {
    if (!job.actualEnd) continue;

    const monthsSince = Math.max(0, (now.getTime() - job.actualEnd.getTime()) / (1000 * 60 * 60 * 24 * 30.44));
    const expectedInterval = org.defaultReminderMonths > 0 ? org.defaultReminderMonths : 12;
    const area = job.materials[0]?.applicationArea ?? null;
    // Wetter, high-use areas wear faster than the standard interval assumes.
    const environmentWeight = area && WET_AREAS.includes(area) ? 1.15 : 1;
    const ratio = (monthsSince / expectedInterval) * environmentWeight;

    const band = ratio >= 1 ? "RED" : ratio >= 0.75 ? "YELLOW" : "GREEN";
    const score = Math.max(0, Math.min(100, Math.round((1 - ratio) * 100)));
    const warrantyActive = job.warranty ? job.warranty.endDate > now : false;

    const factors = {
      monthsSince: +monthsSince.toFixed(1),
      expectedInterval,
      environmentWeight,
      warrantyActive,
      satisfactionRating: job.satisfactionRating,
    };

    await db.jobHealthScore.upsert({
      where: { jobId: job.id },
      update: { score, band, factors, computedAt: now },
      create: { jobId: job.id, score, band, factors },
    });
  }
}

export type QuickStats = { dueFollowUpCount: number; likelyToRebookCount: number };

export async function getQuickStats(sector?: Sector): Promise<QuickStats> {
  const [dueFollowUpCount, approachingHealthy] = await Promise.all([
    db.marketingReminder.count({
      where: {
        organisationId: ORG_ID, status: "SCHEDULED", dueDate: { lte: new Date() },
        ...(sector ? { job: { sector } } : {}),
      },
    }),
    db.jobHealthScore.findMany({
      where: { band: "YELLOW", job: { organisationId: ORG_ID, satisfactionRating: { gte: 4 }, customer: { deletedAt: null }, ...(sector ? { sector } : {}) } },
      select: { jobId: true },
    }),
  ]);
  return { dueFollowUpCount, likelyToRebookCount: approachingHealthy.length };
}

// ---------------------------------------------------------------------------
// Weekly digest + AI (or fallback) narrative
// ---------------------------------------------------------------------------

type WeeklyDigest = {
  revenue: { thisWeek: number; lastMonth: number };
  jobsCompletedThisWeek: number;
  topColours: Array<{ colour: string; count: number }>;
  topProducts: Array<{ product: string; count: number }>;
  mostProfitableServices: Array<{ serviceType: string; avgPrice: number; jobCount: number }>;
  avgJobValue: number;
  repeatCustomerPct: number;
  technicianPerformance: Array<{ name: string; jobsCompleted: number; avgSatisfaction: number | null }>;
  quickStats: QuickStats;
  leadConversion: { totalEnquiries: number; conversionPct: number };
  /** Phase 3, section 4 -- crew figures for the period. Null if they couldn't be computed. */
  crew: { manDaysWorked: number; available: number; utilisation: number | null; poundsPerManDay: number | null; excluded: number } | null;
  /** Phase 4B -- last full Monday-to-Sunday week of outreach. Null with no prospects yet, or if it couldn't be computed. */
  outreach: ({ weekStart: string; weekEnd: string } & WeeklyOutreachStats & { targets: Partial<Record<string, number>> }) | null;
};

async function buildWeeklyDigest(periodStart: Date, periodEnd: Date): Promise<WeeklyDigest> {
  const [weekRevenue, revenueMonths, jobsCompletedThisWeek, colours, products, services, avgValue, repeatPct, techPerf, quickStats, conversion, crew, outreach] =
    await Promise.all([
      db.invoice.aggregate({ _sum: { amount: true }, where: { paidAt: { gte: periodStart }, customer: { organisationId: ORG_ID }, deletedAt: null } }),
      revenueByMonth(1),
      db.job.count({ where: { organisationId: ORG_ID, deletedAt: null, status: "COMPLETED", actualEnd: { gte: periodStart } } }),
      topColours(5),
      topProducts(5),
      mostProfitableServices(),
      avgJobValue(),
      repeatCustomerPct(),
      technicianPerformance(),
      getQuickStats(),
      leadConversion(),
      getCrewWeekStats(periodStart, periodEnd).catch(() => null),
      getWeeklyOutreach(-1).catch(() => null),
    ]);

  return {
    revenue: { thisWeek: Number(weekRevenue._sum.amount ?? 0), lastMonth: revenueMonths[0]?.revenue ?? 0 },
    jobsCompletedThisWeek,
    topColours: colours.map((c) => ({ colour: c.colour, count: c.count })),
    topProducts: products.map((p) => ({ product: p.product, count: p.count })),
    mostProfitableServices: services.slice(0, 5).map((s) => ({ serviceType: s.serviceType, avgPrice: s.avgPrice, jobCount: s.jobCount })),
    avgJobValue: avgValue,
    repeatCustomerPct: repeatPct,
    technicianPerformance: techPerf.slice(0, 5),
    quickStats,
    leadConversion: { totalEnquiries: conversion.totalEnquiries, conversionPct: conversion.conversionPct },
    crew: crew
      ? { manDaysWorked: crew.manDaysWorked, available: crew.available, utilisation: crew.utilisation, poundsPerManDay: crew.money.all.perManDay, excluded: crew.money.excluded }
      : null,
    outreach:
      outreach && outreach.anyProspects
        ? {
            weekStart: outreach.range.start,
            weekEnd: outreach.range.end,
            ...outreach.stats,
            targets: Object.fromEntries(outreach.progress.filter((p) => p.target != null).map((p) => [p.key, p.target as number])),
          }
        : null,
  };
}

function buildFallbackSummary(digest: WeeklyDigest): string {
  const lines: string[] = [];
  lines.push(`This week: ${digest.jobsCompletedThisWeek} job(s) completed, ${formatGBP(digest.revenue.thisWeek)} collected.`);
  if (digest.topColours[0]) lines.push(`Most-used colour: ${digest.topColours[0].colour} (${digest.topColours[0].count} uses).`);
  if (digest.mostProfitableServices[0]) {
    lines.push(`Highest average job value: ${digest.mostProfitableServices[0].serviceType} at ${formatGBP(digest.mostProfitableServices[0].avgPrice)}.`);
  }
  if (digest.technicianPerformance[0]) {
    lines.push(`Busiest technician: ${digest.technicianPerformance[0].name} (${digest.technicianPerformance[0].jobsCompleted} completed jobs).`);
  }
  lines.push(
    `${digest.quickStats.dueFollowUpCount} customer(s) are due a follow-up reminder and ${digest.quickStats.likelyToRebookCount} look likely to rebook soon.`
  );
  if (digest.crew) {
    const c = digest.crew;
    lines.push(
      `Crew: ${c.manDaysWorked} man-days worked of ${c.available} available${c.utilisation != null ? ` (${c.utilisation}% utilisation)` : ""}` +
        `${c.poundsPerManDay != null ? `, ${formatGBP(c.poundsPerManDay)} per man-day` : ""}` +
        `${c.excluded ? ` (${c.excluded} completed job(s) without labour left out)` : ""}.`
    );
  }
  if (digest.outreach) {
    const o = digest.outreach;
    const t = (k: string) => (o.targets[k] != null ? ` (target ${o.targets[k]})` : "");
    lines.push(
      `Outreach last week: ${o.emails} email(s)${t("emails")}, ${o.calls} call(s)${t("calls")}, ${o.conversations} conversation(s)${t("conversations")}, ` +
        `${o.visits} site visit(s) booked${t("visits")}, ${o.converted} turned into an enquiry${t("converted")}; ${o.overdueFollowUps} outreach follow-up(s) overdue.`
    );
  }
  lines.push(`Repeat customer rate: ${digest.repeatCustomerPct}%. Average job value: ${formatGBP(digest.avgJobValue)}.`);
  lines.push("Enable AI (set AI_API_KEY) for a fuller narrative report and revenue forecast.");
  return lines.join(" ");
}

export async function generateWeeklyInsightReport(): Promise<{ id: string }> {
  await computeJobHealthScores();

  const periodEnd = new Date();
  const periodStart = new Date(periodEnd);
  periodStart.setDate(periodStart.getDate() - 7);

  const digest = await buildWeeklyDigest(periodStart, periodEnd);

  let summary: string;
  if (isAiConfigured()) {
    try {
      const provider = getAiProvider();
      const periodLabel = `${periodStart.toLocaleDateString("en-GB")} - ${periodEnd.toLocaleDateString("en-GB")}`;
      summary = await provider.generateBusinessInsight({ periodLabel, digest });
    } catch (err) {
      console.error("AI insight generation failed, falling back to a computed summary", err);
      summary = buildFallbackSummary(digest);
    }
  } else {
    summary = buildFallbackSummary(digest);
  }

  const report = await db.insightReport.create({
    data: { organisationId: ORG_ID, periodStart, periodEnd, summary, data: digest },
    select: { id: true },
  });

  return report;
}

// ---------------------------------------------------------------------------
// Report history
// ---------------------------------------------------------------------------

export type InsightReportListItem = { id: string; periodStart: Date; periodEnd: Date; summary: string; createdAt: Date };

export async function listInsightReports(limit = 12): Promise<InsightReportListItem[]> {
  return db.insightReport.findMany({
    where: { organisationId: ORG_ID },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, periodStart: true, periodEnd: true, summary: true, createdAt: true },
  });
}

export type InsightReportDetail = InsightReportListItem & { data: unknown };

export async function getLatestInsightReport(): Promise<InsightReportDetail | null> {
  const row = await db.insightReport.findFirst({
    where: { organisationId: ORG_ID },
    orderBy: { createdAt: "desc" },
  });
  return row as InsightReportDetail | null;
}
