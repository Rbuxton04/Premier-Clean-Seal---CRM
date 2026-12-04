import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail, Phone } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SectorBadge } from "@/components/sector-badge";
import { RecordActionButton } from "@/components/record-action-button";
import { RecordFollowUps } from "@/components/follow-ups/record-follow-ups";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatGBP } from "@/lib/utils";
import { telHref } from "@/lib/follow-up-math";
import { partnerActivityKindLabels, partnerStatusLabels, partnerTradeLabels } from "@/lib/lead-source";
import type { WorkStats } from "@/lib/work-source-math";
import { enquiryStageLabels } from "@/validators/enquiry";
import { quoteStatusLabels } from "@/validators/quote";
import { jobStatusLabels } from "@/validators/job";
import { getPartner } from "@/services/partner.service";
import { listCustomers } from "@/services/customer.service";
import { PartnerForm } from "../partner-form";
import { LinkEnquiryButton, LogContact } from "./partner-activity";
import { deletePartnerAction } from "../actions";

export const dynamic = "force-dynamic";

function StatGrid({ s }: { s: WorkStats }) {
  const cell = (label: string, value: string, hint?: string) => (
    <div className="rounded-lg border bg-card px-3 py-2" title={hint}>
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-display text-lg font-semibold">{value}</p>
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {cell("Enquiries", String(s.enquiries))}
      {cell("Quotes sent", String(s.quotesSent))}
      {cell("Jobs won", String(s.jobsWon))}
      {cell("Value won", formatGBP(s.completedValue), "Price of completed jobs")}
      {cell("Approved quotes", formatGBP(s.approvedValue), "Totals of won quotes")}
      {cell("Win rate", s.winRate != null ? `${s.winRate}%` : "—")}
    </div>
  );
}

export default async function PartnerPage({ params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "partners", "read"))) return <p className="p-4 text-sm">You don&apos;t have access to referral partners.</p>;
  const partner = await getPartner(params.id);
  if (!partner) notFound();
  const [canUpdate, canDelete, customers] = await Promise.all([can(user.roles, "partners", "update"), can(user.roles, "partners", "delete"), listCustomers()]);
  const tel = telHref(partner.phone);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/partners" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to partners
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight">{partner.name}</h1>
            <Badge variant="secondary">{partnerTradeLabels[partner.trade]}</Badge>
            <Badge variant={partner.status === "ACTIVE" ? "default" : "outline"}>{partnerStatusLabels[partner.status]}</Badge>
          </div>
          {canDelete && (
            <RecordActionButton
              label="Delete partner"
              confirmMessage={`Delete ${partner.name}? Their referred enquiries keep their history.`}
              action={deletePartnerAction.bind(null, partner.id)}
              redirectTo="/partners"
              variant="ghost"
            />
          )}
        </div>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {partner.company && <span>{partner.company}</span>}
          {partner.area && <span>{partner.area}</span>}
          {partner.email && <a href={`mailto:${partner.email}`} className="inline-flex items-center gap-1 hover:text-foreground"><Mail className="h-3.5 w-3.5" />{partner.email}</a>}
          {partner.customer && <Link href={`/customers/${partner.customer.id}`} className="text-primary hover:underline">Also a customer: {partner.customer.name}</Link>}
        </div>
        {tel && (
          <a href={tel} className="mt-3 inline-flex h-11 items-center gap-2 rounded-lg border px-4 text-sm font-medium text-brand-plum hover:bg-accent">
            <Phone className="h-4 w-4" /> Call {partner.phone}
          </a>
        )}
      </div>

      <StatGrid s={partner.stats} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle className="text-base">By sector</CardTitle></CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr><th scope="col" className="py-1">Sector</th><th scope="col" className="py-1 text-right">Enquiries</th><th scope="col" className="py-1 text-right">Sent</th><th scope="col" className="py-1 text-right">Won</th><th scope="col" className="py-1 text-right">Value won</th><th scope="col" className="py-1 text-right">Win rate</th></tr>
                  </thead>
                  <tbody>
                    {(["DOMESTIC", "COMMERCIAL"] as const).map((sec) => {
                      const s = partner.bySector[sec];
                      return (
                        <tr key={sec} className="border-t">
                          <td className="py-1.5"><SectorBadge sector={sec} /></td>
                          <td className="py-1.5 text-right">{s.enquiries}</td>
                          <td className="py-1.5 text-right">{s.quotesSent}</td>
                          <td className="py-1.5 text-right">{s.jobsWon}</td>
                          <td className="py-1.5 text-right">{formatGBP(s.completedValue)}</td>
                          <td className="py-1.5 text-right">{s.winRate != null ? `${s.winRate}%` : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Referred work ({partner.referrals.length})</CardTitle></CardHeader>
            <CardContent>
              {partner.referrals.length === 0 ? (
                <p className="text-sm text-muted-foreground">No enquiries linked yet. On an enquiry, choose a trade referral source and pick {partner.name}.</p>
              ) : (
                <ul className="divide-y">
                  {partner.referrals.map((r) => (
                    <li key={r.enquiryId} className="py-2 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <SectorBadge sector={r.sector} />
                        <Link href={`/enquiries/${r.enquiryId}`} className="font-medium text-primary hover:underline">{r.name}</Link>
                        <span className="text-xs text-muted-foreground">{r.createdAt.toLocaleDateString("en-GB")} · {enquiryStageLabels[r.stage as keyof typeof enquiryStageLabels] ?? r.stage}</span>
                      </div>
                      {(r.quotes.length > 0 || r.jobs.length > 0) && (
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 pl-1 text-xs">
                          {r.quotes.map((q) => (
                            <Link key={q.id} href={`/quotes/${q.id}`} className="hover:underline">
                              Quote {q.quoteNumber}: {quoteStatusLabels[q.status as keyof typeof quoteStatusLabels] ?? q.status} · {formatGBP(q.total)}
                            </Link>
                          ))}
                          {r.jobs.map((j) => (
                            <Link key={j.id} href={`/jobs/${j.id}`} className="hover:underline">
                              Job {j.jobNumber}: {jobStatusLabels[j.status as keyof typeof jobStatusLabels] ?? j.status} · {formatGBP(j.price)}
                            </Link>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {partner.possibleMatches.length > 0 && canUpdate && (
                <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm dark:bg-amber-900/20">
                  <p className="font-medium">Website enquiries that may be from {partner.name}</p>
                  <p className="text-xs text-muted-foreground">The customer named a tradesperson on the form. Nothing is linked until you say so.</p>
                  <ul className="mt-2 space-y-2">
                    {partner.possibleMatches.map((m) => (
                      <li key={m.id} className="flex flex-wrap items-center gap-2">
                        <Link href={`/enquiries/${m.id}`} className="text-primary hover:underline">{m.name}</Link>
                        <span className="text-xs">named &ldquo;{m.referrerName}&rdquo; on {m.createdAt.toLocaleDateString("en-GB")}</span>
                        <LinkEnquiryButton partnerId={partner.id} enquiryId={m.id} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>

          {canUpdate && (
            <Card>
              <CardHeader><CardTitle className="text-base">Edit details</CardTitle></CardHeader>
              <CardContent>
                <PartnerForm
                  mode="edit"
                  id={partner.id}
                  customers={customers.map((c) => ({ id: c.id, name: c.name }))}
                  initial={{
                    name: partner.name, company: partner.company ?? "", trade: partner.trade, phone: partner.phone ?? "", email: partner.email ?? "",
                    area: partner.area ?? "", notes: partner.notes ?? "", status: partner.status, customerId: partner.customer?.id ?? "",
                  }}
                />
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <RecordFollowUps refs={{ referralPartnerId: partner.id }} defaultTitle={`Call ${partner.name}`} />

          <Card>
            <CardHeader><CardTitle className="text-base">Activity &amp; notes</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {canUpdate && <LogContact partnerId={partner.id} />}
              {partner.notes && <p className="whitespace-pre-wrap rounded-md bg-muted/40 p-2 text-sm">{partner.notes}</p>}
              {partner.activities.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing logged yet.</p>
              ) : (
                <ol className="space-y-2">
                  {partner.activities.map((a) => (
                    <li key={a.id} className="text-sm">
                      <p className="text-xs text-muted-foreground">
                        {partnerActivityKindLabels[a.kind]} · {a.occurredAt.toLocaleDateString("en-GB")}{a.userName ? ` · ${a.userName}` : ""}
                      </p>
                      {a.note && <p className="whitespace-pre-wrap">{a.note}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
