import { Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatGBP } from "@/lib/utils";
import type { CrewMetrics, CrewPeriodMetrics } from "@/services/crew-metrics.service";

// Phase 3, section 4 -- the dashboard "Crew" card. Definitions are in the
// title attributes and in src/lib/crew-metrics.ts.

function money(v: number | null): string {
  return v == null ? "—" : formatGBP(v);
}

function Period({ p, planMetres, planBathrooms }: { p: CrewPeriodMetrics; planMetres: number | null; planBathrooms: number | null }) {
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <p className="text-sm font-semibold">{p.label}</p>
      <dl className="grid grid-cols-3 gap-3 text-sm">
        <div title="Hours of labour dated in this period ÷ hours in a man-day">
          <dt className="text-xs text-muted-foreground">Man-days worked</dt>
          <dd className="font-display text-lg font-semibold">{p.manDaysWorked}</dd>
        </div>
        <div title="Working days × active operatives, minus days off and bank holidays">
          <dt className="text-xs text-muted-foreground">Available</dt>
          <dd className="font-display text-lg font-semibold">{p.available}</dd>
        </div>
        <div title="Man-days worked ÷ available">
          <dt className="text-xs text-muted-foreground">Utilisation</dt>
          <dd className="font-display text-lg font-semibold">{p.utilisation == null ? "—" : `${p.utilisation}%`}</dd>
        </div>
      </dl>
      <div title="Price ex VAT ÷ man-days, completed jobs (by finish date) with labour recorded">
        <p className="mb-1 text-xs text-muted-foreground">£ per man-day</p>
        <dl className="grid grid-cols-3 gap-3 text-sm">
          <div><dt className="text-[11px] text-teal-700 dark:text-teal-300">Domestic</dt><dd className="font-semibold">{money(p.money.DOMESTIC.perManDay)}</dd></div>
          <div><dt className="text-[11px] text-orange-700 dark:text-orange-300">Commercial</dt><dd className="font-semibold">{money(p.money.COMMERCIAL.perManDay)}</dd></div>
          <div><dt className="text-[11px] text-muted-foreground">All</dt><dd className="font-semibold">{money(p.money.all.perManDay)}</dd></div>
        </dl>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <dt className="text-muted-foreground">Metres / man-day</dt>
          <dd className="font-medium">{p.productivity.metresPerManDay ?? "—"}{planMetres != null && <span className="text-muted-foreground"> (plan {planMetres})</span>}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Bathrooms / man-day</dt>
          <dd className="font-medium">{p.productivity.bathroomsPerManDay ?? "—"}{planBathrooms != null && <span className="text-muted-foreground"> (plan {planBathrooms})</span>}</dd>
        </div>
      </dl>
      {p.money.excluded > 0 && (
        <p className="text-[11px] text-muted-foreground">Excluded: {p.money.excluded} completed job{p.money.excluded === 1 ? "" : "s"} with no labour recorded.</p>
      )}
    </div>
  );
}

function weekLabel(d: string) {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export function CrewCard({ metrics }: { metrics: CrewMetrics }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4 text-brand-plum" aria-hidden /> Crew
        </CardTitle>
        <p className="text-xs text-muted-foreground">One man-day = {metrics.workingDayHours} hours. The Domestic / Commercial split always shows both sectors.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <Period p={metrics.thisMonth} planMetres={metrics.planMetresPerManDay} planBathrooms={metrics.planBathroomsPerManDay} />
          <Period p={metrics.lastMonth} planMetres={metrics.planMetresPerManDay} planBathrooms={metrics.planBathroomsPerManDay} />
        </div>
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Booked, next 4 weeks (named operative-days ÷ available; TBC shown separately)</p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {metrics.strip.map((w) => (
              <li key={w.weekStart} className="rounded-md border p-2 text-xs">
                <p className="font-medium">w/c {weekLabel(w.weekStart)}</p>
                <div className="my-1 h-2 w-full rounded-full bg-muted" role="img" aria-label={`${w.pct ?? 0}% booked`}>
                  <div className={`h-2 rounded-full ${w.pct != null && w.pct > 100 ? "bg-amber-500" : "bg-brand-plum"}`} style={{ width: `${Math.min(100, w.pct ?? 0)}%` }} />
                </div>
                <p>{w.booked} / {w.available} days{w.pct != null ? ` · ${w.pct}%` : ""}</p>
                {w.tbc > 0 && <p className="text-amber-700 dark:text-amber-300">+ {w.tbc} TBC</p>}
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}
