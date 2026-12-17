import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Globe, BedDouble, CalendarClock, Mail, Phone, Users, StickyNote, ArrowRightLeft, Linkedin, MapPin, FileText } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RecordFollowUps } from "@/components/follow-ups/record-follow-ups";
import { ProspectTypeIcon } from "@/components/outreach/prospect-type-icon";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatGBP } from "@/lib/utils";
import { activityKindLabels, outcomeLabels, prospectStageLabels, prospectTypeLabels, type ActivityKindWithStage } from "@/lib/outreach-rules";
import { enquiryStageLabels } from "@/validators/enquiry";
import { listAssignees, ukToday } from "@/services/follow-up.service";
import { getPropertySummary, listResealDue } from "@/services/hotel-property.service";
import { getOutreachSettings, getProspect, listCustomerOptionsForProspects } from "@/services/prospect.service";
import { ContactsPanel } from "./contacts-panel";
import { ProspectWorkspace } from "./prospect-workspace";
import { ProspectDetailsEditor } from "./prospect-details-editor";

export const dynamic = "force-dynamic";

const kindIcon: Record<ActivityKindWithStage, typeof Mail> = {
  EMAIL_SENT: Mail, CALL: Phone, VOICEMAIL: Phone, MEETING: Users, SITE_VISIT: MapPin, LINKEDIN: Linkedin, LETTER: FileText, NOTE: StickyNote, STAGE_CHANGE: ArrowRightLeft,
};

export default async function ProspectPage({ params, searchParams }: { params: { id: string }; searchParams: { from?: string } }) {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "prospects", "read"))) return <p className="p-4 text-sm">You don&apos;t have access to outreach.</p>;
  const p = await getProspect(params.id);
  if (!p) notFound();
  const today = ukToday();
  const [canUpdate, canDelete, canConvert, settings, customers, hotelSummary, resealDue, owners] = await Promise.all([
    can(user.roles, "prospects", "update"),
    can(user.roles, "prospects", "delete"),
    can(user.roles, "customers", "create"),
    getOutreachSettings(),
    listCustomerOptionsForProspects(),
    p.hotelProperty ? getPropertySummary(p.hotelProperty.id).catch(() => null) : Promise.resolve(null),
    p.hotelProperty ? listResealDue().then((rows) => rows.find((r) => r.propertyId === p.hotelProperty!.id) ?? null).catch(() => null) : Promise.resolve(null),
    listAssignees(),
  ]);
  const ownerName = p.ownerName ?? user.name ?? null;
  const fmtDay = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
  const overdue = p.nextActionDate != null && p.nextActionDate < today;

  return (
    <div className="space-y-5">
      <div>
        <Link href="/outreach" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Outreach
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 font-display text-2xl font-semibold tracking-tight">
              <ProspectTypeIcon type={p.type} className="h-5 w-5 shrink-0 text-brand-plum" /> <span className="min-w-0 break-words">{p.name}</span>
            </h1>
            <p className="text-sm text-muted-foreground">
              {prospectTypeLabels[p.type]}{p.town ? ` · ${p.town}` : ""}{p.region ? `, ${p.region}` : ""}{p.ownerName ? ` · owner ${p.ownerName}` : ""}
            </p>
            <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={p.stage === "WON" ? "success" : p.stage === "LOST" ? "danger" : p.stage === "NOT_NOW" ? "secondary" : "default"}>{prospectStageLabels[p.stage]}</Badge>
            {p.stage === "NOT_NOW" && p.notNowUntil && <span className="text-xs text-muted-foreground">until {new Date(`${p.notNowUntil}T12:00:00Z`).toLocaleDateString("en-GB")}</span>}
          </div>
        </div>
        {searchParams.from === "hotel" && <p className="mt-2 rounded-md border bg-muted/40 p-2 text-sm">This hotel is already a prospect — here it is.</p>}
        {p.stage === "LOST" && p.lostReason && <p className="mt-2 text-sm text-muted-foreground">Lost: {p.lostReason}</p>}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-3">
          <p className="text-xs text-muted-foreground">Next action</p>
          <p className={`font-display text-lg font-semibold ${overdue ? "text-destructive" : ""}`}>
            {p.nextActionDate ? new Date(`${p.nextActionDate}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "—"}
            {overdue && <span className="block text-xs font-normal">overdue</span>}
          </p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-muted-foreground">Last contact</p>
          <p className="font-display text-lg font-semibold">{p.lastContact ? new Date(`${p.lastContact.date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "None yet"}</p>
          {p.lastContact && <p className="text-xs text-muted-foreground">{activityKindLabels[p.lastContact.kind]}</p>}
        </Card>
        <Card className="p-3">
          <p className="text-xs text-muted-foreground">Est. annual value</p>
          <p className="font-display text-lg font-semibold">{p.estimatedAnnualValue != null ? formatGBP(p.estimatedAnnualValue) : "—"}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-muted-foreground">Rooms</p>
          <p className="font-display text-lg font-semibold">{p.rooms ?? p.hotelProperty?.totalBedrooms ?? "—"}</p>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0 space-y-5">
          <ProspectWorkspace
            prospect={{ id: p.id, name: p.name, stage: p.stage, rooms: p.rooms ?? p.hotelProperty?.totalBedrooms ?? null, customerId: p.customer?.id ?? null, hasHotel: !!p.hotelProperty || !!p.hotelGroup }}
            contacts={p.contacts}
            templates={settings.templates}
            ownerName={ownerName}
            customers={customers}
            today={today}
            canUpdate={canUpdate}
            canConvert={canUpdate && canConvert}
          />

          <RecordFollowUps refs={{ prospectId: p.id }} defaultTitle={`Call ${p.contacts[0]?.name ? `${p.contacts[0].name} at ` : ""}${p.name}`} />

          <Card>
            <CardHeader><CardTitle className="text-base">Timeline</CardTitle></CardHeader>
            <CardContent>
              {p.activities.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing logged yet. Tap Emailed or Called above when you get in touch.</p>
              ) : (
                <ol className="space-y-3">
                  {p.activities.map((a) => {
                    const Icon = kindIcon[a.kind];
                    return (
                      <li key={a.id} className="flex gap-3 text-sm">
                        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${a.kind === "STAGE_CHANGE" ? "text-muted-foreground" : "text-brand-plum"}`} aria-hidden />
                        <div className="min-w-0">
                          <p>
                            <span className="font-medium">{a.kind === "STAGE_CHANGE" ? "Stage" : activityKindLabels[a.kind]}</span>
                            {a.outcome && ` · ${outcomeLabels[a.outcome]}`}
                            {a.contactName && a.kind !== "STAGE_CHANGE" && <span className="text-muted-foreground"> · {a.contactName}</span>}
                          </p>
                          {a.summary && <p className="break-words text-muted-foreground">{a.summary}</p>}
                          <p className="text-xs text-muted-foreground">{fmtDay(a.occurredAt)}{a.createdByName ? ` · ${a.createdByName}` : ""}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader><CardTitle className="text-base">Contacts</CardTitle></CardHeader>
            <CardContent><ContactsPanel prospectId={p.id} contacts={p.contacts} canUpdate={canUpdate} /></CardContent>
          </Card>

          {(p.hotelProperty || p.hotelGroup || p.customer || p.enquiries.length > 0) && (
            <Card>
              <CardHeader><CardTitle className="text-base">Linked records</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {p.hotelProperty && (
                  <div>
                    <Link href={`/properties/${p.hotelProperty.id}`} className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"><Building2 className="h-4 w-4" /> {p.hotelProperty.name}</Link>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><BedDouble className="h-3.5 w-3.5" /> {p.hotelProperty.totalBedrooms ?? "?"} rooms · {hotelSummary?.totalRooms ?? 0} bathrooms tracked{hotelSummary && hotelSummary.counts.done > 0 ? ` · ${hotelSummary.counts.done} done` : ""}</p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <CalendarClock className="h-3.5 w-3.5" />
                      {resealDue ? `${resealDue.dueRoomCount} room${resealDue.dueRoomCount === 1 ? "" : "s"} due a reseal (≈ ${formatGBP(resealDue.estimatedValueGbp)})` : `Reseal every ${p.hotelProperty.resealIntervalMonths} months · none due`}
                    </p>
                  </div>
                )}
                {p.hotelGroup && <p><Link href={`/properties/groups/${p.hotelGroup.id}`} className="font-medium text-primary hover:underline">{p.hotelGroup.name}</Link> <span className="text-xs text-muted-foreground">hotel group</span></p>}
                {p.customer && <p><Link href={`/customers/${p.customer.id}`} className="font-medium text-primary hover:underline">{p.customer.name}{p.customer.company ? ` (${p.customer.company})` : ""}</Link> <span className="text-xs text-muted-foreground">customer</span></p>}
                {p.enquiries.map((e) => (
                  <p key={e.id}><Link href={`/enquiries/${e.id}`} className="text-primary hover:underline">Enquiry {e.createdAt.toLocaleDateString("en-GB")}</Link> <span className="text-xs text-muted-foreground">{enquiryStageLabels[e.stage as keyof typeof enquiryStageLabels] ?? e.stage}</span></p>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {p.website && <p><a href={p.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 break-all text-primary hover:underline"><Globe className="h-4 w-4 shrink-0" /> {p.website.replace(/^https?:\/\//, "")}</a></p>}
              {p.postcode && <p className="text-muted-foreground">{p.postcode}</p>}
              {p.source && <p className="text-muted-foreground">Found via: {p.source}</p>}
              {p.notes && <p className="whitespace-pre-wrap">{p.notes}</p>}
              <ProspectDetailsEditor
                id={p.id}
                canUpdate={canUpdate}
                canDelete={canDelete}
                owners={owners}
                initial={{
                  name: p.name, type: p.type, town: p.town ?? "", region: p.region ?? "", postcode: p.postcode ?? "", website: p.website ?? "",
                  estimatedAnnualValue: p.estimatedAnnualValue != null ? String(p.estimatedAnnualValue) : "", rooms: p.rooms != null ? String(p.rooms) : "",
                  source: p.source ?? "", notes: p.notes ?? "", ownerId: p.ownerId ?? "", hotelPropertyId: p.hotelProperty?.id ?? "", hotelGroupId: p.hotelGroup?.id ?? "",
                  contactName: "", contactRole: "", contactEmail: "", contactPhone: "",
                }}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
