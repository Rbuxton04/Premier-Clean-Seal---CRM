import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatGBP } from "@/lib/utils";
import { sectorLabels, sectorColours, type Sector } from "@/lib/sector";
import type { SectorSplitReport, SectorSplitFigures } from "@/services/sector-split.service";
import { SectorSplitPeriodSelector } from "./sector-split-period-selector";

function ShareBar({ label, pct, sector }: { label: string; pct: number; sector: Sector }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{label}</span>
        <span>{pct}%</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-muted">
        <div className={`h-1.5 rounded-full ${sector === "DOMESTIC" ? "bg-teal-600" : "bg-orange-600"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function SectorColumn({ sector, figures }: { sector: Sector; figures: SectorSplitFigures }) {
  const colours = sectorColours[sector];
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <p className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${colours.bgClass} ${colours.textClass} ${colours.darkClass}`}>
        {sectorLabels[sector]}
      </p>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <div title="Sum of paid invoices in this period -- same definition as the Dashboard's own Revenue KPIs above.">
          <p className="text-xs text-muted-foreground">Revenue</p>
          <p className="font-display text-lg font-semibold">{formatGBP(figures.revenue)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Completed jobs</p>
          <p className="font-display text-lg font-semibold">{figures.completedJobs}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Average job value</p>
          <p className="font-display text-lg font-semibold">{formatGBP(figures.avgJobValue)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Repeat customers</p>
          <p className="font-display text-lg font-semibold">{figures.repeatCustomerPct}%</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Quotes sent / won</p>
          <p className="font-display text-lg font-semibold">{figures.quotesSent} / {figures.quotesWon}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Win rate</p>
          <p className="font-display text-lg font-semibold">{figures.winRatePct}%</p>
        </div>
      </div>

      <div className="rounded-md border bg-muted/30 p-2.5">
        <p className="text-xs text-muted-foreground">
          Gross margin <span className="font-medium text-foreground">(materials only -- labour isn&apos;t recorded yet)</span>
        </p>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="font-display text-base font-semibold">{formatGBP(figures.grossMarginAfterMaterials)}</span>
          {figures.grossMarginPct != null && <span className="text-xs text-muted-foreground">{figures.grossMarginPct}%</span>}
        </div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">Materials cost: {formatGBP(figures.materialsCost)}</p>
      </div>

      <div className="space-y-2 pt-1">
        <ShareBar label="Share of revenue" pct={figures.revenueSharePct} sector={sector} />
        <ShareBar label="Share of completed jobs" pct={figures.jobsSharePct} sector={sector} />
      </div>
    </div>
  );
}

/**
 * Always shown, whatever the top-bar All/Domestic/Commercial switch says
 * -- its whole purpose is the side-by-side comparison, so it never filters
 * itself away. Has its own period picker instead (Sector Phase 1, section
 * 3), independent of the top-bar one.
 */
export function SectorSplitCard({ report }: { report: SectorSplitReport }) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-sm">Domestic vs commercial</CardTitle>
        <SectorSplitPeriodSelector current={report.period.preset} />
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-xs text-muted-foreground">{report.period.label}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <SectorColumn sector="DOMESTIC" figures={report.domestic} />
          <SectorColumn sector="COMMERCIAL" figures={report.commercial} />
        </div>
      </CardContent>
    </Card>
  );
}
