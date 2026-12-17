import Link from "next/link";
import type { Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { formatGBP } from "@/lib/utils";
import { SectorFilterNotice } from "@/components/sector-filter-notice";
import { getSectorFilter } from "@/lib/sector-filter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { isAiConfigured } from "@/lib/ai";
import {
  revenueByMonth,
  jobsByMonth,
  leadConversion,
  topColours,
  topProducts,
  repeatRevenueByMonth,
} from "@/services/analytics.service";
import { getLatestInsightReport, getQuickStats } from "@/services/insight.service";
import { getAlerts, type AlertItem } from "@/services/alerts.service";
import { AlertsPanel } from "./alerts-panel";
import { RevenueChart } from "@/components/charts/revenue-chart";
import { MonthlyJobsChart } from "@/components/charts/monthly-jobs-chart";
import { LeadConversionChart } from "@/components/charts/lead-conversion-chart";
import { TopColoursChart } from "@/components/charts/top-colours-chart";
import { TopProductsChart } from "@/components/charts/top-products-chart";
import { RepeatRevenueChart } from "@/components/charts/repeat-revenue-chart";
import { GenerateInsightButton } from "../insights/generate-insight-button";
import { getSectorSplitReport, type SectorSplitPreset } from "@/services/sector-split.service";
import { SectorSplitCard } from "./sector-split-card";
import { CrewCard } from "./crew-card";
import { getCrewMetrics } from "@/services/crew-metrics.service";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { can, hasAnyRole } from "@/lib/permissions";
import { getSnoozeOptions, listAssignees, listDueToday } from "@/services/follow-up.service";
import { FollowUpsCard } from "./follow-ups-card";
import { WorkSourceDashboardCard } from "@/components/work-source/work-source-report";
import { OutreachWeekCard } from "./outreach-week-card";
import { TendersCard } from "./tenders-card";
import { listOpenTenders } from "@/services/tender.service";
import { getWeeklyOutreach } from "@/services/outreach-report.service";

export const dynamic = "force-dynamic";

async function loadCharts(dbOnline: boolean, sector?: Sector) {
  if (!dbOnline) return null;
  try {
    const [revenue6, revenue12, jobsMonthly, conversion, colours, products, repeatRevenue] = await Promise.all([
      revenueByMonth(6, sector),
      revenueByMonth(12, sector),
      jobsByMonth(12, sector),
      leadConversion(sector),
      topColours(8, sector),
      topProducts(8, sector),
      repeatRevenueByMonth(12, sector),
    ]);
    return { revenue6, revenue12, jobsMonthly, conversion, colours, products, repeatRevenue };
  } catch {
    return null;
  }
}

async function loadAlerts(dbOnline: boolean, sector?: Sector): Promise<AlertItem[]> {
  if (!dbOnline) return [];
  try {
    return await getAlerts(sector);
  } catch {
    return [];
  }
}

async function loadInsightsPanel(dbOnline: boolean, sector?: Sector) {
  if (!dbOnline) return null;
  try {
    const [latest, quickStats] = await Promise.all([getLatestInsightReport(), getQuickStats(sector)]);
    return { latest, quickStats };
  } catch {
    return null;
  }
}

type Kpi = { label: string; value: string; hint?: string };

async function loadKpis(sector?: Sector): Promise<{ kpis: Kpi[]; dbOnline: boolean }> {
  const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
  const startOfWeek = new Date(startOfDay); startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay() + 1);
  const startOfMonth = new Date(startOfDay.getFullYear(), startOfDay.getMonth(), 1);
  const startOfYear = new Date(startOfDay.getFullYear(), 0, 1);

  const sectorWhere = sector ? { sector } : {};
  try {
    const [
      jobsToday, jobsThisWeek, newEnquiries, quotesAwaiting, activeJobs,
      completedJobs, followUpsDue, revenueMonth, revenueYear, avgJob,
    ] = await Promise.all([
      db.job.count({ where: { deletedAt: null, customer: { deletedAt: null }, scheduledStart: { gte: startOfDay } , status: { in: ["BOOKED", "IN_PROGRESS"] }, ...sectorWhere } }),
      db.job.count({ where: { deletedAt: null, customer: { deletedAt: null }, scheduledStart: { gte: startOfWeek }, status: { in: ["BOOKED", "IN_PROGRESS"] }, ...sectorWhere } }),
      db.enquiry.count({ where: { stage: "NEW", ...sectorWhere } }),
      db.quote.count({ where: { deletedAt: null, customer: { deletedAt: null }, status: { in: ["SENT", "VIEWED"] }, ...sectorWhere } }),
      db.job.count({ where: { deletedAt: null, customer: { deletedAt: null }, status: "IN_PROGRESS", ...sectorWhere } }),
      db.job.count({ where: { deletedAt: null, customer: { deletedAt: null }, status: "COMPLETED", ...sectorWhere } }),
      db.marketingReminder.count({ where: { status: "SCHEDULED", dueDate: { lte: new Date() }, ...(sector ? { job: { sector } } : {}) } }),
      db.invoice.aggregate({ _sum: { amount: true }, where: { deletedAt: null, paidAt: { gte: startOfMonth }, ...sectorWhere } }),
      db.invoice.aggregate({ _sum: { amount: true }, where: { deletedAt: null, paidAt: { gte: startOfYear }, ...sectorWhere } }),
      db.job.aggregate({ _avg: { price: true }, where: { deletedAt: null, status: "COMPLETED", ...sectorWhere } }),
    ]);

    return {
      dbOnline: true,
      kpis: [
        { label: "Jobs today", value: String(jobsToday) },
        { label: "Jobs this week", value: String(jobsThisWeek) },
        { label: "New enquiries", value: String(newEnquiries) },
        { label: "Quotes awaiting approval", value: String(quotesAwaiting) },
        { label: "Active jobs", value: String(activeJobs) },
        { label: "Completed jobs", value: String(completedJobs) },
        { label: "Service reminders due", value: String(followUpsDue) },
        { label: "Revenue this month", value: formatGBP(Number(revenueMonth._sum.amount ?? 0)) },
        { label: "Revenue this year", value: formatGBP(Number(revenueYear._sum.amount ?? 0)) },
        { label: "Average job value", value: formatGBP(Number(avgJob._avg.price ?? 0)) },
      ],
    };
  } catch {
    // Database not reachable yet — show the shell rather than crashing.
    return {
      dbOnline: false,
      kpis: [
        "Jobs today", "Jobs this week", "New enquiries", "Quotes awaiting approval",
        "Active jobs", "Completed jobs", "Service reminders due",
        "Revenue this month", "Revenue this year", "Average job value",
      ].map((label) => ({ label, value: "—" })),
    };
  }
}

const SECTOR_SPLIT_PRESETS: SectorSplitPreset[] = ["month", "last3months", "last12months", "ytd"];

export default async function DashboardPage({ searchParams }: { searchParams: { splitPeriod?: string } }) {
  // Phase 3, section 5 -- technician-only users land on My day.
  const me = await getCurrentUser();
  if (me && me.roles.length > 0 && me.roles.every((r) => r === "TECHNICIAN")) redirect("/my-day");
  const sectorFilter = await getSectorFilter();
  const { kpis, dbOnline } = await loadKpis(sectorFilter ?? undefined);
  const alerts = await loadAlerts(dbOnline, sectorFilter ?? undefined);
  const charts = await loadCharts(dbOnline, sectorFilter ?? undefined);
  const insights = await loadInsightsPanel(dbOnline, sectorFilter ?? undefined);
  const aiConfigured = isAiConfigured();

  const splitPreset = SECTOR_SPLIT_PRESETS.find((p) => p === searchParams.splitPeriod) ?? "month";
  const sectorSplit = dbOnline ? await getSectorSplitReport(splitPreset).catch(() => null) : null;
  // Phase 4A, section 1 -- Today's follow-ups (overdue + today, mine first).
  const followUps =
    dbOnline && me && (await can(me.roles, "followUps", "read"))
      ? await Promise.all([listDueToday(me.id), getSnoozeOptions(), listAssignees()]).catch((err) => { console.error("Follow-ups card failed:", err); return null; })
      : null;
  // Phase 4A, section 6 -- compact "Where work comes from" (links to the Insights report).
  const showWorkSource = dbOnline && me ? await can(me.roles, "insights", "read").catch(() => false) : false;
  // Phase 4B, section 3 -- only once there is at least one prospect, so it doesn't sit empty before outreach starts.
  const outreachWeek =
    dbOnline && me && (await can(me.roles, "prospects", "read").catch(() => false))
      ? await getWeeklyOutreach().then((w) => (w.anyProspects ? w : null)).catch((err) => { console.error("Outreach card failed:", err); return null; })
      : null;
  // Phase 4B, section 4 -- open tenders (sector switch respected; nothing shown with none open).
  const openTenders = dbOnline && hasAnyRole(me, ["ADMIN", "OFFICE", "ESTIMATOR", "SALES", "READONLY"])
    ? await listOpenTenders(sectorFilter ?? undefined).catch((err) => { console.error("Tenders card failed:", err); return []; })
    : [];
  const crewMetrics = dbOnline
    ? await getCrewMetrics(sectorFilter ?? undefined).catch((err) => { console.error("Crew metrics failed:", err); return null; })
    : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Dashboard</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <SectorFilterNotice sector={sectorFilter} />
        {!dbOnline && (
          <div className="mt-3">
            <Badge variant="warning">
              Database not connected — set DATABASE_URL, then run: npx prisma migrate dev &amp;&amp; npm run db:seed
            </Badge>
          </div>
        )}
      </div>

      {dbOnline && <AlertsPanel alerts={alerts} />}

      {followUps && (
        <FollowUpsCard
          data={followUps[0]}
          snoozeOptions={followUps[1]}
          assignees={followUps[2]}
          meId={me?.id ?? null}
          canEditAll={hasAnyRole(me, ["ADMIN", "OFFICE", "ESTIMATOR", "SALES"])}
        />
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardHeader className="pb-1">
              <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {k.label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-display text-2xl font-semibold">{k.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {sectorSplit && <SectorSplitCard report={sectorSplit} />}

      {openTenders.length > 0 && <TendersCard tenders={openTenders} />}

      {outreachWeek && <OutreachWeekCard data={outreachWeek} />}

      {crewMetrics && <CrewCard metrics={crewMetrics} />}

      {showWorkSource && <WorkSourceDashboardCard sector={sectorFilter ?? undefined} />}

      {charts && (
        <div className="grid gap-4 lg:grid-cols-2">
          <RevenueChart data6={charts.revenue6} data12={charts.revenue12} />
          <MonthlyJobsChart data={charts.jobsMonthly} />
          <LeadConversionChart data={charts.conversion} />
          <RepeatRevenueChart data={charts.repeatRevenue} />
          <TopColoursChart data={charts.colours} />
          <TopProductsChart data={charts.products} />
        </div>
      )}

      {insights && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-sm">AI business insights</CardTitle>
            <GenerateInsightButton />
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border bg-card px-4 py-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Due follow-up</p>
                <p className="font-display text-lg font-semibold">{insights.quickStats.dueFollowUpCount}</p>
              </div>
              <div className="rounded-lg border bg-card px-4 py-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Likely to rebook</p>
                <p className="font-display text-lg font-semibold">{insights.quickStats.likelyToRebookCount}</p>
              </div>
            </div>

            {insights.latest ? (
              <div>
                <p className="text-xs text-muted-foreground">
                  {new Date(insights.latest.periodStart).toLocaleDateString("en-GB")} –{" "}
                  {new Date(insights.latest.periodEnd).toLocaleDateString("en-GB")}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm">{insights.latest.summary}</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No report yet — generate the first one above.</p>
            )}

            {!aiConfigured && (
              <p className="text-xs text-muted-foreground">
                AI_API_KEY isn&apos;t set — reports use the computed stat summary above rather than a full AI narrative.
              </p>
            )}

            <Link href="/insights" className="inline-block text-xs font-medium text-primary hover:underline">
              View report history →
            </Link>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
