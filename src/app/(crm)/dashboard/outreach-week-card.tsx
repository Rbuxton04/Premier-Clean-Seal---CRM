import Link from "next/link";
import { Target } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { weeklyTargetLabels } from "@/lib/outreach-templates";
import type { WeeklyOutreach } from "@/services/outreach-report.service";

// Phase 4B, section 3 -- "Outreach this week" (Monday to today). Targets
// come from Settings -> Outreach and are optional; with none set it's
// just the counts.

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function OutreachWeekCard({ data }: { data: WeeklyOutreach }) {
  const { stats, progress } = data;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Target className="h-4 w-4 text-brand-plum" aria-hidden /> Outreach this week
          <span className="text-xs font-normal text-muted-foreground">from Mon {fmt(data.range.start)}</span>
        </CardTitle>
        <Link href="/outreach?needs=1" className="text-xs font-medium text-primary hover:underline">Needs action →</Link>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {progress.map((p) => (
            <div key={p.key} className="rounded-lg border p-2.5">
              <dt className="text-xs text-muted-foreground">{weeklyTargetLabels[p.key]}</dt>
              <dd className="font-display text-xl font-semibold">
                {p.value}
                {p.target != null && <span className={cn("ml-1 text-xs font-normal", p.met ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>/ {p.target}</span>}
              </dd>
              {p.pct != null && (
                <div className="mt-1 h-1.5 rounded-full bg-muted" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.pct} aria-label={`${weeklyTargetLabels[p.key]}: ${p.value} of ${p.target}`}>
                  <div className={cn("h-1.5 rounded-full", p.met ? "bg-emerald-600" : "bg-brand-plum")} style={{ width: `${p.pct}%` }} />
                </div>
              )}
            </div>
          ))}
          <div className="rounded-lg border p-2.5">
            <dt className="text-xs text-muted-foreground">Overdue follow-ups</dt>
            <dd className={cn("font-display text-xl font-semibold", stats.overdueFollowUps > 0 && "text-destructive")}>{stats.overdueFollowUps}</dd>
          </div>
        </dl>
        {!data.hasTargets && <p className="mt-2 text-xs text-muted-foreground">Set weekly targets in <Link href="/settings/outreach" className="text-primary underline">Settings → Outreach</Link> if you want them.</p>}
      </CardContent>
    </Card>
  );
}
