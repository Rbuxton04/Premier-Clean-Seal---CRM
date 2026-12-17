import Link from "next/link";
import type { Sector } from "@prisma/client";
import { Gavel, Target } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatGBP } from "@/lib/utils";
import { funnelStepLabels, funnelSteps, type Funnel } from "@/lib/outreach-math";
import { prospectTypeLabels, type ProspectType } from "@/lib/outreach-rules";
import { workPeriodLabels, type WorkPeriod } from "@/lib/work-source-math";
import { getOutreachReport } from "@/services/outreach-report.service";

// Phase 4B, section 5 -- outreach funnel, by prospect type, days to won,
// and tenders, on Insights under "Where work comes from" (same period).
// Definitions in src/lib/outreach-math.ts, spelled out under each table.

const pct = (n: number | null) => (n == null ? "—" : `${n}%`);

function FunnelBars({ f }: { f: Funnel }) {
  const max = Math.max(1, f.counts.contacted);
  return (
    <ol className="space-y-1.5" aria-label="Outreach funnel">
      {funnelSteps.map((s) => (
        <li key={s} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-2 text-sm sm:grid-cols-[9rem_1fr_7rem]">
          <span>{funnelStepLabels[s]}</span>
          <span className="h-5 rounded bg-muted" aria-hidden>
            <span className="block h-5 rounded bg-brand-plum" style={{ width: `${Math.max(f.counts[s] ? 2 : 0, Math.round((f.counts[s] / max) * 100))}%` }} />
          </span>
          <span className="text-right tabular-nums">
            <strong>{f.counts[s]}</strong>
            {s !== "contacted" && <span className="ml-1 text-xs text-muted-foreground">{pct(f.stepRates[s])}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export async function OutreachReport({ period, sector }: { period: WorkPeriod; sector?: Sector }) {
  const r = await getOutreachReport(period, sector).catch((err) => { console.error("Outreach report failed", err); return null; });
  if (!r) return null;
  if (!r.anyProspects && !r.anyTenders) return null;
  const f = r.funnel;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Target className="h-4 w-4 text-brand-plum" aria-hidden /> Outreach and tenders <span className="text-sm font-normal text-muted-foreground">· {workPeriodLabels[period]}</span></CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {sector === "DOMESTIC" ? (
          <p className="text-sm text-muted-foreground">Outreach and tenders are commercial work -- switch the top bar to All or Commercial to see them.</p>
        ) : (
          <>
            {r.anyProspects && (
              <section aria-labelledby="funnel-h" className="space-y-3">
                <h3 id="funnel-h" className="text-sm font-semibold">Outreach funnel</h3>
                {f.counts.contacted === 0 ? (
                  <p className="text-sm text-muted-foreground">No prospect was first contacted in this period. <Link href="/outreach" className="text-primary underline">Go to outreach</Link>.</p>
                ) : (
                  <>
                    <FunnelBars f={f} />
                    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-lg border p-2.5"><dt className="text-xs text-muted-foreground">Contacted → won</dt><dd className="font-display text-xl font-semibold">{pct(f.overallRate)}</dd></div>
                      <div className="rounded-lg border p-2.5">
                        <dt className="text-xs text-muted-foreground">Value won</dt>
                        <dd className="font-display text-xl font-semibold">{formatGBP(f.valueWon)}</dd>
                        {f.valueWonEstimated > 0 && <dd className="text-xs text-muted-foreground">incl. {formatGBP(f.valueWonEstimated)} estimated</dd>}
                      </div>
                      <div className="rounded-lg border p-2.5">
                        <dt className="text-xs text-muted-foreground">Avg days, first contact → won</dt>
                        <dd className="font-display text-xl font-semibold">{f.avgDaysToWon ?? "—"}</dd>
                        {f.avgDaysToWonCount > 0 && <dd className="text-xs text-muted-foreground">from {f.avgDaysToWonCount} won</dd>}
                      </div>
                      <div className="rounded-lg border p-2.5"><dt className="text-xs text-muted-foreground">Won</dt><dd className="font-display text-xl font-semibold">{f.counts.won} <span className="text-sm font-normal text-muted-foreground">of {f.counts.contacted}</span></dd></div>
                    </dl>

                    {r.byType.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[560px] text-sm">
                          <caption className="sr-only">Outreach funnel by prospect type</caption>
                          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                            <tr>
                              <th scope="col" className="py-1.5 pr-2">Type</th>
                              {funnelSteps.map((s) => <th key={s} scope="col" className="py-1.5 text-right">{funnelStepLabels[s]}</th>)}
                              <th scope="col" className="py-1.5 text-right">Win rate</th>
                              <th scope="col" className="py-1.5 text-right">Value won</th>
                              <th scope="col" className="py-1.5 text-right">Avg days</th>
                            </tr>
                          </thead>
                          <tbody>
                            {r.byType.map((t) => (
                              <tr key={t.type} className="border-t">
                                <th scope="row" className="py-1.5 pr-2 text-left font-normal">{prospectTypeLabels[t.type as ProspectType] ?? t.type}</th>
                                {funnelSteps.map((s) => <td key={s} className="py-1.5 text-right tabular-nums">{t.funnel.counts[s]}</td>)}
                                <td className="py-1.5 text-right tabular-nums">{pct(t.funnel.overallRate)}</td>
                                <td className="py-1.5 text-right tabular-nums">{formatGBP(t.funnel.valueWon)}</td>
                                <td className="py-1.5 text-right tabular-nums">{t.funnel.avgDaysToWon ?? "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Prospects first contacted in the period, each counted up to the furthest step it has reached so far (a prospect later lost still
                      counts for the visit it had). In conversation = a stage move there, or a call where someone answered, or a meeting. Quoted / won also
                      count quotes on enquiries made from the prospect. Value won = the won quotes; a prospect marked won with no quote counts at its
                      estimated annual value. Days to won = first contact to being marked won.
                    </p>
                  </>
                )}
              </section>
            )}

            {r.anyTenders && (
              <section aria-labelledby="tenders-h" className="space-y-2">
                <h3 id="tenders-h" className="flex items-center gap-1.5 text-sm font-semibold"><Gavel className="h-4 w-4 text-brand-plum" aria-hidden /> Tenders</h3>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div className="rounded-lg border p-2.5"><dt className="text-xs text-muted-foreground">Submitted</dt><dd className="font-display text-xl font-semibold">{r.tenders.submitted}</dd></div>
                  <div className="rounded-lg border p-2.5"><dt className="text-xs text-muted-foreground">Won</dt><dd className="font-display text-xl font-semibold">{r.tenders.won}</dd><dd className="text-xs text-muted-foreground">{r.tenders.lost} lost · {r.tenders.pending} waiting</dd></div>
                  <div className="rounded-lg border p-2.5"><dt className="text-xs text-muted-foreground">Win rate</dt><dd className="font-display text-xl font-semibold">{pct(r.tenders.winRate)}</dd></div>
                  <div className="rounded-lg border p-2.5"><dt className="text-xs text-muted-foreground">Value won</dt><dd className="font-display text-xl font-semibold">{formatGBP(r.tenders.value)}</dd></div>
                  <div className="rounded-lg border p-2.5"><dt className="text-xs text-muted-foreground">Missed deadlines</dt><dd className={`font-display text-xl font-semibold ${r.tenders.missed ? "text-destructive" : ""}`}>{r.tenders.missed}</dd></div>
                </dl>
                <p className="text-xs text-muted-foreground">
                  Tenders submitted in the period. Won = a won quote, or the enquiry accepted, booked or completed; lost = rejected, or every quote
                  declined or expired. Win rate counts decided tenders only (won ÷ won + lost). Missed = due in the period, deadline passed, never
                  submitted. <Link href="/enquiries?tenders=1" className="text-primary underline">See tenders</Link>.
                </p>
              </section>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
