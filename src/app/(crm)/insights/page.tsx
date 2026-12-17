import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isAiConfigured } from "@/lib/ai";
import { listInsightReports, getQuickStats } from "@/services/insight.service";
import type { InsightReportListItem, QuickStats } from "@/services/insight.service";
import { GenerateInsightButton } from "./generate-insight-button";
import type { Sector } from "@prisma/client";
import { SectorFilterNotice } from "@/components/sector-filter-notice";
import { getSectorFilter } from "@/lib/sector-filter";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { hasRole } from "@/lib/permissions";
import { formatGBP } from "@/lib/utils";
import { monthRange } from "@/lib/crew-metrics";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { getOperativeTable } from "@/services/crew-metrics.service";
import type { OperativeRow } from "@/lib/crew-metrics";
import { TopPartnersCard } from "@/components/partners/top-partners-card";
import { WorkSourceReport } from "@/components/work-source/work-source-report";
import { OutreachReport } from "@/components/outreach/outreach-report";
import { workPeriods, type WorkPeriod } from "@/lib/work-source-math";

export const dynamic = "force-dynamic";

async function loadInsights(sector?: Sector) {
  try {
    const [reports, quickStats] = await Promise.all([listInsightReports(20), getQuickStats(sector)]);
    return { reports, quickStats, dbOnline: true };
  } catch {
    return { reports: [] as InsightReportListItem[], quickStats: null as QuickStats | null, dbOnline: false };
  }
}

export default async function InsightsPage({ searchParams }: { searchParams: { crew?: string; wp?: string } }) {
  const sectorFilter = await getSectorFilter();
  const { reports, quickStats, dbOnline } = await loadInsights(sectorFilter ?? undefined);
  // Phase 3, section 4 -- per-operative figures are ADMIN ONLY.
  const isAdmin = hasRole(await getCurrentUser(), "ADMIN");
  const crewLast = searchParams.crew === "last";
  const crewRange = monthRange(dateToUkWallTime(new Date()).date, crewLast ? -1 : 0);
  const operativeRows: OperativeRow[] | null = isAdmin && dbOnline
    ? await getOperativeTable(crewRange.start, crewRange.end, sectorFilter ?? undefined).catch(() => null)
    : null;
  const aiConfigured = isAiConfigured();
  const workPeriod: WorkPeriod = (workPeriods as readonly string[]).includes(searchParams.wp ?? "") ? (searchParams.wp as WorkPeriod) : "12m";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Insights</h1>
          <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
          <SectorFilterNotice sector={sectorFilter} />
        </div>
        {dbOnline && <GenerateInsightButton />}
      </div>

      {!dbOnline && (
        <Badge variant="warning">
          Database not connected — set DATABASE_URL, then run: npx prisma migrate dev &amp;&amp; npm run db:seed
        </Badge>
      )}

      {dbOnline && (
        <>
          {!aiConfigured && (
            <Badge variant="warning">
              AI_API_KEY isn&apos;t set — reports use a computed stat summary rather than a full AI narrative. Charts and
              numbers are unaffected.
            </Badge>
          )}

          {quickStats && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Card>
                <CardHeader className="pb-1">
                  <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Due follow-up</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="font-display text-2xl font-semibold">{quickStats.dueFollowUpCount}</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-1">
                  <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Likely to rebook</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="font-display text-2xl font-semibold">{quickStats.likelyToRebookCount}</p>
                </CardContent>
              </Card>
            </div>
          )}

          {operativeRows && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Crew by operative <span className="text-xs font-normal text-muted-foreground">(Admin only)</span></CardTitle>
                <div className="flex gap-1 text-xs">
                  <Link href="/insights" className={`rounded-full border px-2.5 py-1 ${!crewLast ? "border-brand-plum bg-brand-plum text-white" : "hover:bg-accent"}`}>This month</Link>
                  <Link href="/insights?crew=last" className={`rounded-full border px-2.5 py-1 ${crewLast ? "border-brand-plum bg-brand-plum text-white" : "hover:bg-accent"}`}>Last month</Link>
                </div>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 font-medium">Operative</th>
                      <th className="py-2 text-right font-medium">Man-days worked</th>
                      <th className="py-2 text-right font-medium">Available</th>
                      <th className="py-2 text-right font-medium">Utilisation</th>
                      <th className="py-2 text-right font-medium">Completed jobs</th>
                      <th className="py-2 text-right font-medium">£ per man-day</th>
                    </tr>
                  </thead>
                  <tbody>
                    {operativeRows.map((r) => (
                      <tr key={r.userId} className="border-b last:border-0">
                        <td className="py-2">{r.name}</td>
                        <td className="py-2 text-right">{r.manDaysWorked}</td>
                        <td className="py-2 text-right">{r.available}</td>
                        <td className="py-2 text-right">{r.utilisation == null ? "—" : `${r.utilisation}%`}</td>
                        <td className="py-2 text-right">{r.jobs}</td>
                        <td className="py-2 text-right">{r.perManDay == null ? "—" : formatGBP(r.perManDay)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-muted-foreground">
                  Revenue on a completed job (ex VAT) is shared between the people who worked it by their hours, so these add up to the company figure.
                  Jobs with no labour recorded are left out.
                </p>
              </CardContent>
            </Card>
          )}

          <WorkSourceReport period={workPeriod} sector={sectorFilter ?? undefined} basePath="/insights" />

          {/* Phase 4B, section 5 -- same period as "Where work comes from". */}
          <OutreachReport period={workPeriod} sector={sectorFilter ?? undefined} />

          <TopPartnersCard sector={sectorFilter ?? undefined} />

          <Card>
            <CardHeader>
              <CardTitle>Report history</CardTitle>
            </CardHeader>
            <CardContent>
              {reports.length === 0 ? (
                <p className="text-sm text-muted-foreground">No reports yet — generate the first one above.</p>
              ) : (
                <ul className="space-y-4">
                  {reports.map((r) => (
                    <li key={r.id} className="rounded-lg border p-4">
                      <p className="text-xs text-muted-foreground">
                        {new Date(r.periodStart).toLocaleDateString("en-GB")} – {new Date(r.periodEnd).toLocaleDateString("en-GB")}
                        {" · "}Generated {new Date(r.createdAt).toLocaleDateString("en-GB")}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm">{r.summary}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
