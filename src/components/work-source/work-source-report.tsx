import Link from "next/link";
import type { Sector } from "@prisma/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatGBP } from "@/lib/utils";
import { leadSourceKindLabels, type LeadSourceKind } from "@/lib/lead-source";
import { quoteLostReasonLabels, type QuoteLostReason } from "@/lib/quote-follow-up-math";
import { workPeriodLabels, workPeriods, type WorkPeriod, type WorkStats } from "@/lib/work-source-math";
import { getWorkSourceReport, type WorkSourceRow } from "@/services/work-source.service";

// Phase 4A, section 6 -- "Where work comes from" on Insights. Respects the
// top-bar sector switch. Definitions live in src/lib/work-source-math.ts and
// are spelled out under the tables.

const pct = (n: number | null) => (n == null ? "—" : `${n}%`);
const money = (n: number | null) => (n == null ? "—" : formatGBP(n));

function StatsTable({ rows, totals, label, linkPartners }: { rows: WorkSourceRow[]; totals?: WorkStats; label: string; linkPartners?: boolean }) {
  const name = (r: WorkSourceRow) =>
    linkPartners && r.key ? <Link href={`/partners/${r.key}`} className="text-primary hover:underline">{r.name}</Link>
      : r.key === null && !linkPartners ? <Link href="/enquiries?source=unknown" className="text-amber-700 hover:underline dark:text-amber-400">{r.name}</Link>
      : r.name;
  return (
    <>
      {/* Phone: one card per row */}
      <ul className="space-y-2 md:hidden">
        {rows.map((r) => (
          <li key={r.key ?? "unknown"} className="rounded-md border p-2 text-sm">
            <p className="font-medium">{name(r)}</p>
            <p className="text-xs text-muted-foreground">
              {r.stats.enquiries} enq · {r.stats.quotesSent} quoted · {r.stats.quotesWon} won · {pct(r.stats.winRate)}
            </p>
            <p className="text-xs">Approved {money(r.stats.approvedValue)} · Completed {money(r.stats.completedValue)} · Avg job {money(r.stats.avgJobValue)}</p>
          </li>
        ))}
      </ul>
      {/* Wider: table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <caption className="sr-only">{label}</caption>
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="py-1.5 pr-2">{label}</th>
              <th scope="col" className="py-1.5 text-right">Enquiries</th>
              <th scope="col" className="py-1.5 text-right">Quotes sent</th>
              <th scope="col" className="py-1.5 text-right">Won</th>
              <th scope="col" className="py-1.5 text-right">Win rate</th>
              <th scope="col" className="py-1.5 text-right" title="Totals of the won quotes, as quoted">Approved quotes</th>
              <th scope="col" className="py-1.5 text-right" title="Price of the jobs completed from them">Completed jobs</th>
              <th scope="col" className="py-1.5 text-right">Avg job</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key ?? "unknown"} className="border-t">
                <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                  {name(r)}
                  {r.kind && r.name !== leadSourceKindLabels[r.kind as LeadSourceKind] && <span className="block text-xs text-muted-foreground">{leadSourceKindLabels[r.kind as LeadSourceKind]}</span>}
                </th>
                <td className="py-1.5 text-right tabular-nums">{r.stats.enquiries}</td>
                <td className="py-1.5 text-right tabular-nums">{r.stats.quotesSent}</td>
                <td className="py-1.5 text-right tabular-nums">{r.stats.quotesWon}</td>
                <td className="py-1.5 text-right tabular-nums">{pct(r.stats.winRate)}</td>
                <td className="py-1.5 text-right tabular-nums">{money(r.stats.approvedValue)}</td>
                <td className="py-1.5 text-right tabular-nums">{money(r.stats.completedValue)}</td>
                <td className="py-1.5 text-right tabular-nums">{money(r.stats.avgJobValue)}</td>
              </tr>
            ))}
            {totals && (
              <tr className="border-t-2 font-medium">
                <th scope="row" className="py-1.5 pr-2 text-left">All enquiries</th>
                <td className="py-1.5 text-right tabular-nums">{totals.enquiries}</td>
                <td className="py-1.5 text-right tabular-nums">{totals.quotesSent}</td>
                <td className="py-1.5 text-right tabular-nums">{totals.quotesWon}</td>
                <td className="py-1.5 text-right tabular-nums">{pct(totals.winRate)}</td>
                <td className="py-1.5 text-right tabular-nums">{money(totals.approvedValue)}</td>
                <td className="py-1.5 text-right tabular-nums">{money(totals.completedValue)}</td>
                <td className="py-1.5 text-right tabular-nums">{money(totals.avgJobValue)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

export async function WorkSourceReport({ period, sector, basePath }: { period: WorkPeriod; sector?: Sector; basePath: string }): Promise<JSX.Element> {
  const r = await getWorkSourceReport(period, sector);
  const chip = (active: boolean) => `rounded-full px-3 py-1 text-xs font-medium ${active ? "bg-brand-plum text-white" : "border text-muted-foreground hover:bg-accent"}`;
  const lostTotal = r.lost.reduce((n, x) => n + x.count, 0);
  const lostValue = r.lost.reduce((n, x) => n + x.value, 0);

  return (
    <Card id="where-work-comes-from">
      <CardHeader className="space-y-2">
        <CardTitle className="text-base">Where work comes from</CardTitle>
        <nav aria-label="Report period" className="flex flex-wrap gap-2">
          {workPeriods.map((p) => (
            <Link key={p} href={`${basePath}?wp=${p}#where-work-comes-from`} className={chip(p === period)} aria-current={p === period ? "true" : undefined}>
              {workPeriodLabels[p]}
            </Link>
          ))}
        </nav>
        <p className="text-xs text-muted-foreground">
          Enquiries that came in {r.from ? `from ${new Date(`${r.from}T12:00:00Z`).toLocaleDateString("en-GB")} to today` : "at any time"}, followed through to quotes and jobs.
          {r.unknown.unknown > 0 && (
            <> {r.unknown.unknown} of {r.unknown.total} ({pct(r.unknown.percent)}) have no source recorded — <Link href="/enquiries?source=unknown" className="text-primary underline">fill them in</Link> for a truer picture.</>
          )}
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        {r.totals.enquiries === 0 ? (
          <p className="text-sm text-muted-foreground">No enquiries in this period.</p>
        ) : (
          <section aria-labelledby="wwcf-source">
            <h3 id="wwcf-source" className="mb-2 text-sm font-medium">By lead source</h3>
            <StatsTable rows={r.bySource} totals={r.totals} label="Source" />
          </section>
        )}

        {r.byPartner.length > 0 && (
          <section aria-labelledby="wwcf-partner">
            <h3 id="wwcf-partner" className="mb-2 text-sm font-medium">By referral partner</h3>
            <StatsTable rows={r.byPartner} label="Partner" linkPartners />
          </section>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="wwcf-lost">
            <h3 id="wwcf-lost" className="mb-2 text-sm font-medium">Why quotes were lost</h3>
            {r.lost.length === 0 ? (
              <p className="text-sm text-muted-foreground">No lost quotes in this period.</p>
            ) : (
              <table className="w-full text-sm">
                <caption className="sr-only">Lost quotes by reason</caption>
                <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr><th scope="col" className="py-1">Reason</th><th scope="col" className="py-1 text-right">Quotes</th><th scope="col" className="py-1 text-right">Value</th></tr>
                </thead>
                <tbody>
                  {r.lost.map((x) => (
                    <tr key={x.reason} className="border-t">
                      <th scope="row" className="py-1 text-left font-normal">{x.reason === "NOT_RECORDED" ? <span className="text-muted-foreground">Not recorded</span> : quoteLostReasonLabels[x.reason as QuoteLostReason] ?? x.reason}</th>
                      <td className="py-1 text-right tabular-nums">{x.count}</td>
                      <td className="py-1 text-right tabular-nums">{formatGBP(x.value)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 font-medium">
                    <th scope="row" className="py-1 text-left">Total</th>
                    <td className="py-1 text-right tabular-nums">{lostTotal}</td>
                    <td className="py-1 text-right tabular-nums">{formatGBP(Math.round(lostValue * 100) / 100)}</td>
                  </tr>
                </tbody>
              </table>
            )}
          </section>

          <section aria-labelledby="wwcf-fu">
            <h3 id="wwcf-fu" className="mb-2 text-sm font-medium">Follow-up calls and win rate</h3>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-md border p-2">
                <dt className="text-xs text-muted-foreground">With a follow-up call logged</dt>
                <dd className="font-display text-lg font-semibold">{pct(r.followUp.withCall.winRate)}</dd>
                <dd className="text-xs text-muted-foreground">{r.followUp.withCall.won} won of {r.followUp.withCall.sent} sent</dd>
              </div>
              <div className="rounded-md border p-2">
                <dt className="text-xs text-muted-foreground">Without</dt>
                <dd className="font-display text-lg font-semibold">{pct(r.followUp.withoutCall.winRate)}</dd>
                <dd className="text-xs text-muted-foreground">{r.followUp.withoutCall.won} won of {r.followUp.withoutCall.sent} sent</dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">
              An indication, not proof: quotes that got a call may differ in other ways (size, how keen the customer was). A call counts when a Call follow-up on the quote was marked done.
            </p>
          </section>
        </div>

        <p className="text-xs text-muted-foreground">
          Quotes sent = not drafts or deleted. Won = approved, or turned into a job that wasn&apos;t cancelled. Win rate = won ÷ sent. Approved quotes = the won quotes&apos; totals as quoted;
          completed jobs = the price of the jobs finished from them; avg job = completed jobs value ÷ number completed. Lost reasons and the follow-up figures cover every quote created in the period.
          {r.directQuotes.sent > 0 && ` ${r.directQuotes.sent} quote${r.directQuotes.sent === 1 ? " was" : "s were"} made without an enquiry (${r.directQuotes.won} won, ${formatGBP(r.directQuotes.approvedValue)} approved), so ${r.directQuotes.sent === 1 ? "it isn't" : "they aren't"} in the source tables.`}
        </p>
      </CardContent>
    </Card>
  );
}

/** Dashboard: top sources by completed value in the last 12 months, plus how much has no source. */
export async function WorkSourceDashboardCard({ sector }: { sector?: Sector }): Promise<JSX.Element | null> {
  const r = await getWorkSourceReport("12m", sector).catch((err) => {
    console.error("Work source card failed", err);
    return null;
  });
  if (!r) return null;
  const top = r.bySource.filter((x) => x.key !== null).slice(0, 3);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <CardTitle className="text-base">Where work comes from <span className="text-xs font-normal text-muted-foreground">(12 months)</span></CardTitle>
        <Link href="/insights#where-work-comes-from" className="text-sm text-primary hover:underline">Full report</Link>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {top.length === 0 ? (
          <p className="text-muted-foreground">No sources recorded yet. Pick the source on each enquiry to see what&apos;s bringing work in.</p>
        ) : (
          <ol className="space-y-1.5">
            {top.map((x) => (
              <li key={x.key} className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate">{x.name} <span className="text-xs text-muted-foreground">· {x.stats.enquiries} enq · {pct(x.stats.winRate)} win</span></span>
                <span className="shrink-0 tabular-nums" title="Completed jobs value">{formatGBP(x.stats.completedValue)}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="text-xs text-muted-foreground">
          Value = completed jobs. Overall win rate {pct(r.totals.winRate)}.
          {r.unknown.unknown > 0 && <> <Link href="/enquiries?source=unknown" className="text-amber-700 underline dark:text-amber-400">{r.unknown.unknown} enquir{r.unknown.unknown === 1 ? "y has" : "ies have"} no source</Link>.</>}
        </p>
      </CardContent>
    </Card>
  );
}
