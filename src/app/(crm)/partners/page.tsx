import Link from "next/link";
import { Handshake, Phone, Plus } from "lucide-react";
import type { PartnerStatus, PartnerTrade } from "@prisma/client";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatGBP } from "@/lib/utils";
import { telHref } from "@/lib/follow-up-math";
import { partnerStatusLabels, partnerStatuses, partnerTradeLabels, partnerTrades } from "@/lib/lead-source";
import { listPartnerAreas, listPartners, runQuietPartnerCheck } from "@/services/partner.service";

export const dynamic = "force-dynamic";

// Phase 4A, section 3 -- referral partners and what they've sent. Figures
// count every enquiry linked to the partner, ever (definitions in
// src/lib/work-source-math.ts). Deliberately not sector-filtered here --
// the detail page splits by sector.

export default async function PartnersPage({ searchParams }: { searchParams: { q?: string; trade?: string; status?: string; area?: string } }) {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "partners", "read"))) return <p className="p-4 text-sm">You don&apos;t have access to referral partners.</p>;
  // Section 3.4 -- the lightweight gone-quiet check also runs here (the daily cron does it too); never duplicates.
  await runQuietPartnerCheck().catch((err) => console.error("Quiet partner check failed", err));
  const trade = partnerTrades.find((t) => t === searchParams.trade) as PartnerTrade | undefined;
  const status = partnerStatuses.find((s) => s === searchParams.status) as PartnerStatus | undefined;
  const [partners, areas, canCreate] = await Promise.all([
    listPartners({ q: searchParams.q, trade, status, area: searchParams.area || undefined }),
    listPartnerAreas(),
    can(user.roles, "partners", "create"),
  ]);
  const filtered = Boolean(searchParams.q || trade || status || searchParams.area);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Referral partners</h1>
          <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
          <p className="mt-2 text-sm text-muted-foreground">The plumbers, tilers, fitters and agents who send you work -- and what it&apos;s been worth.</p>
        </div>
        {canCreate && (
          <Button asChild size="sm">
            <Link href="/partners/new"><Plus className="h-3.5 w-3.5" /> Add partner</Link>
          </Button>
        )}
      </div>

      <form className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]" role="search" aria-label="Filter partners">
        <div>
          <label className="sr-only" htmlFor="pq">Search</label>
          <Input id="pq" name="q" defaultValue={searchParams.q} placeholder="Search name, company, phone, email" />
        </div>
        <div>
          <label className="sr-only" htmlFor="ptrade">Trade</label>
          <Select id="ptrade" name="trade" defaultValue={trade ?? ""}>
            <option value="">Any trade</option>
            {partnerTrades.map((t) => <option key={t} value={t}>{partnerTradeLabels[t]}</option>)}
          </Select>
        </div>
        <div>
          <label className="sr-only" htmlFor="pstatus">Status</label>
          <Select id="pstatus" name="status" defaultValue={status ?? ""}>
            <option value="">Any status</option>
            {partnerStatuses.map((s) => <option key={s} value={s}>{partnerStatusLabels[s]}</option>)}
          </Select>
        </div>
        <div>
          <label className="sr-only" htmlFor="parea">Area</label>
          <Select id="parea" name="area" defaultValue={searchParams.area ?? ""}>
            <option value="">Any area</option>
            {areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </Select>
        </div>
        <div className="flex gap-2">
          <Button type="submit" variant="outline">Filter</Button>
          {filtered && <Button asChild variant="ghost"><Link href="/partners">Clear</Link></Button>}
        </div>
      </form>

      {partners.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <Handshake className="mx-auto mb-2 h-8 w-8 text-brand-plum" aria-hidden />
          <p className="font-medium">{filtered ? "No partners match those filters" : "No referral partners yet"}</p>
          {!filtered && <p className="mt-1 text-sm text-muted-foreground">Add the trades who send you work, then pick them as the source on each enquiry they refer.</p>}
        </div>
      ) : (
        <>
          {/* Phone: cards */}
          <ul className="space-y-2 md:hidden">
            {partners.map((p) => (
              <li key={p.id}>
                <Card>
                  <CardContent className="flex items-start gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <Link href={`/partners/${p.id}`} className="font-medium text-primary hover:underline">{p.name}</Link>
                      <p className="text-xs text-muted-foreground">{[partnerTradeLabels[p.trade], p.company, p.area].filter(Boolean).join(" · ")}</p>
                      <p className="mt-1 text-xs">
                        {p.stats.enquiries} referred · {p.stats.quotesSent} quoted · {p.stats.jobsWon} won · {formatGBP(p.stats.completedValue)}
                        {p.stats.winRate != null ? ` · ${p.stats.winRate}% win` : ""}
                      </p>
                      {p.status !== "ACTIVE" && <Badge variant="outline" className="mt-1">{partnerStatusLabels[p.status]}</Badge>}
                    </div>
                    {telHref(p.phone) && (
                      <a href={telHref(p.phone)!} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-brand-plum" aria-label={`Call ${p.name}`}>
                        <Phone className="h-4 w-4" />
                      </a>
                    )}
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
          {/* Desktop: table */}
          <div className="hidden overflow-x-auto rounded-lg border md:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2">Partner</th>
                  <th scope="col" className="px-3 py-2">Trade</th>
                  <th scope="col" className="px-3 py-2">Area</th>
                  <th scope="col" className="px-3 py-2 text-right">Enquiries</th>
                  <th scope="col" className="px-3 py-2 text-right">Quotes sent</th>
                  <th scope="col" className="px-3 py-2 text-right">Jobs won</th>
                  <th scope="col" className="px-3 py-2 text-right" title="Completed job price">Value won</th>
                  <th scope="col" className="px-3 py-2 text-right">Win rate</th>
                  <th scope="col" className="px-3 py-2">Last referral</th>
                </tr>
              </thead>
              <tbody>
                {partners.map((p) => (
                  <tr key={p.id} className="border-t">
                    <td className="px-3 py-2">
                      <Link href={`/partners/${p.id}`} className="font-medium text-primary hover:underline">{p.name}</Link>
                      {p.company && <span className="block text-xs text-muted-foreground">{p.company}</span>}
                      {p.status !== "ACTIVE" && <Badge variant="outline" className="mt-0.5">{partnerStatusLabels[p.status]}</Badge>}
                    </td>
                    <td className="px-3 py-2">{partnerTradeLabels[p.trade]}</td>
                    <td className="px-3 py-2">{p.area ?? "—"}</td>
                    <td className="px-3 py-2 text-right">{p.stats.enquiries}</td>
                    <td className="px-3 py-2 text-right">{p.stats.quotesSent}</td>
                    <td className="px-3 py-2 text-right">{p.stats.jobsWon}</td>
                    <td className="px-3 py-2 text-right">{formatGBP(p.stats.completedValue)}</td>
                    <td className="px-3 py-2 text-right">{p.stats.winRate != null ? `${p.stats.winRate}%` : "—"}</td>
                    <td className="px-3 py-2">{p.stats.lastEnquiryAt ? p.stats.lastEnquiryAt.toLocaleDateString("en-GB") : "Never"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Quotes sent = not drafts. Jobs won = an approved quote or a job that wasn&apos;t cancelled. Value won = the price of completed jobs. Win rate = won ÷ sent.
          </p>
        </>
      )}
    </div>
  );
}
