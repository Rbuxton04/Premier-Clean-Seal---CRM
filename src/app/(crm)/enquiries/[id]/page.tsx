import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail, Phone, MapPin, FileText } from "lucide-react";
import { getEnquiry, findMatchingCustomers, listAssigneeOptions } from "@/services/enquiry.service";
import { listProductOptions } from "@/services/property.service";
import { getPendingAnalysisTask } from "@/services/ai.service";
import { isAiConfigured } from "@/lib/ai";
import { isSupabaseStorageConfigured } from "@/lib/storage/supabase";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SectorBadge } from "@/components/sector-badge";
import { Button } from "@/components/ui/button";
import { workTypeLabels, contactMethodLabels, priorityLabels, enquiryStageLabels } from "@/validators/enquiry";
import { propertyTypeLabels } from "@/validators/customer";
import { MediaLightbox } from "./media-lightbox";
import { EnquiryFieldsForm } from "./enquiry-fields-form";
import { AiAnalysisPanel } from "./ai-analysis-panel";
import type { Findings } from "@/lib/ai/provider";
import { LinkToCustomerButton, ConvertToCustomerButton } from "./enquiry-convert-buttons";
import { RecordFollowUps } from "@/components/follow-ups/record-follow-ups";
import { SourceBadge } from "@/components/source-badge";
import { SourcePanel } from "./source-panel";
import { TenderPanel } from "./tender-panel";
import { getTenderPrepDate, tenderItemFor } from "@/services/tender.service";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { listLeadSourceOptions } from "@/services/lead-source.service";
import { listPartnerOptions } from "@/services/partner.service";
import { listCustomers } from "@/services/customer.service";
import { suggestLeadSourceKind } from "@/lib/lead-source";
import { getCurrentUser } from "@/lib/auth";
import { can, hasAnyRole } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function EnquiryDetailPage({ params }: { params: { id: string } }) {
  const enquiry = await getEnquiry(params.id);
  if (!enquiry) notFound();

  const [assignees, matchingCustomers, products, pendingTask, sources, partners, customers, user] = await Promise.all([
    listAssigneeOptions(),
    enquiry.customerId ? Promise.resolve([]) : findMatchingCustomers(enquiry.email, enquiry.phone),
    listProductOptions(),
    getPendingAnalysisTask(enquiry.id),
    listLeadSourceOptions(),
    listPartnerOptions(),
    listCustomers(),
    getCurrentUser(),
  ]);
  const canEditSource = hasAnyRole(user, ["ADMIN", "OFFICE", "ESTIMATOR", "SALES"]);
  const canAddPartner = user ? await can(user.roles, "partners", "create") : false;
  // Phase 4B, section 4 -- tender countdown and the open "Prepare tender" follow-up.
  const tender = tenderItemFor({ ...enquiry, customer: enquiry.customer ? { name: enquiry.customer.name, company: null } : null });
  const prepDate = enquiry.isTender ? await getTenderPrepDate(enquiry.id) : null;
  const showTender = enquiry.sector === "COMMERCIAL" || enquiry.isTender;
  const aiConfigured = isAiConfigured();
  const photosAvailable = isSupabaseStorageConfigured();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/enquiries" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to enquiries
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl font-semibold tracking-tight">{enquiry.name}</h1>
          <SectorBadge sector={enquiry.sector} />
          <Badge variant="secondary">{enquiryStageLabels[enquiry.stage as keyof typeof enquiryStageLabels]}</Badge>
          <Badge variant="outline">{priorityLabels[enquiry.priority as keyof typeof priorityLabels]} priority</Badge>
          <SourceBadge source={enquiry.leadSource} partner={enquiry.referralPartner} referrerName={enquiry.referrerName} />
        </div>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <div className="mt-2 flex flex-wrap gap-4 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1"><Mail className="h-3.5 w-3.5" />{enquiry.email}</span>
          <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{enquiry.phone}</span>
          <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{enquiry.addressText}, {enquiry.postcode}</span>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle>Submission details</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Company</p>
                  <p className="text-sm">{enquiry.company || "—"}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Property type</p>
                  <p className="text-sm">{propertyTypeLabels[enquiry.propertyType as keyof typeof propertyTypeLabels]}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Preferred contact</p>
                  <p className="text-sm">{contactMethodLabels[enquiry.preferredContact as keyof typeof contactMethodLabels]}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Preferred date</p>
                  <p className="text-sm">{enquiry.preferredDate ? new Date(enquiry.preferredDate).toLocaleDateString("en-GB") : "No preference"}</p>
                </div>
              </div>

              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Type of work</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {enquiry.workTypes.map((w) => (
                    <Badge key={w} variant="secondary">{workTypeLabels[w as keyof typeof workTypeLabels] ?? w}</Badge>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Description</p>
                <p className="whitespace-pre-wrap text-sm">{enquiry.description}</p>
              </div>

              <Badge variant={enquiry.consentGiven ? "success" : "warning"}>
                {enquiry.consentGiven ? "Consent given" : "Consent not recorded"}
              </Badge>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Photos &amp; videos</CardTitle></CardHeader>
            <CardContent>
              <MediaLightbox files={enquiry.files} />
            </CardContent>
          </Card>

          <AiAnalysisPanel
            enquiryId={enquiry.id}
            analysis={
              enquiry.aiAnalysis
                ? {
                    ...enquiry.aiAnalysis,
                    findings: enquiry.aiAnalysis.findings as Findings,
                    suggestedProducts: enquiry.aiAnalysis.suggestedProducts as Array<{ label: string }>,
                  }
                : null
            }
            pendingTask={pendingTask}
            configured={aiConfigured}
            photosAvailable={photosAvailable}
            hasPhotos={enquiry.files.some((f) => f.kind === "PHOTO")}
            products={products}
            hasCustomer={Boolean(enquiry.customerId)}
          />
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Manage</CardTitle></CardHeader>
            <CardContent>
              <EnquiryFieldsForm
                enquiryId={enquiry.id}
                stage={enquiry.stage}
                priority={enquiry.priority}
                assignedToId={enquiry.assignedToId}
                estimatedValue={enquiry.estimatedValue}
                sector={enquiry.sector}
                assignees={assignees}
              />
            </CardContent>
          </Card>

          {showTender && (
            <Card id="tender" className={tender?.urgent ? "border-red-300 dark:border-red-900" : undefined}>
              <CardHeader><CardTitle>Tender</CardTitle></CardHeader>
              <CardContent>
                <TenderPanel
                  enquiryId={enquiry.id}
                  canEdit={canEditSource}
                  isTender={enquiry.isTender}
                  dueDate={enquiry.tenderDueAt ? dateToUkWallTime(enquiry.tenderDueAt).date : null}
                  dueTime={enquiry.tenderDueAt ? dateToUkWallTime(enquiry.tenderDueAt).time : null}
                  reference={enquiry.tenderReference}
                  portal={enquiry.tenderPortal}
                  submittedAt={enquiry.tenderSubmittedAt ? enquiry.tenderSubmittedAt.toISOString() : null}
                  countdown={tender?.countdown ?? null}
                  urgent={tender?.urgent ?? false}
                  overdue={tender?.overdue ?? false}
                  prepDate={prepDate}
                />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>Where it came from</CardTitle></CardHeader>
            <CardContent>
              <SourcePanel
                enquiryId={enquiry.id}
                current={{ leadSourceId: enquiry.leadSourceId, referralPartnerId: enquiry.referralPartnerId, referredByCustomerId: enquiry.referredByCustomerId, referrerName: enquiry.referrerName }}
                sources={sources}
                partners={partners}
                customers={customers.filter((c) => c.id !== enquiry.customerId).map((c) => ({ id: c.id, name: c.name }))}
                suggestedKind={suggestLeadSourceKind(enquiry.description)}
                canEdit={canEditSource}
                canAddPartner={canAddPartner}
              />
            </CardContent>
          </Card>

          <RecordFollowUps refs={{ enquiryId: enquiry.id }} defaultTitle={`Call ${enquiry.name} about their enquiry`} />

          <Card>
            <CardHeader><CardTitle>Customer</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {enquiry.customer ? (
                <div>
                  <p className="text-sm">Linked to</p>
                  <Link href={`/customers/${enquiry.customer.id}`} className="font-medium text-primary hover:underline">
                    {enquiry.customer.name}
                  </Link>
                </div>
              ) : (
                <>
                  {matchingCustomers.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground">Possible existing customer{matchingCustomers.length > 1 ? "s" : ""}:</p>
                      {matchingCustomers.map((c) => (
                        <div key={c.id} className="flex items-center justify-between gap-2 rounded-md border p-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{c.name}</p>
                            <p className="truncate text-xs text-muted-foreground">{c.email ?? c.phone}</p>
                          </div>
                          <LinkToCustomerButton enquiryId={enquiry.id} customerId={c.id} />
                        </div>
                      ))}
                    </div>
                  )}
                  <ConvertToCustomerButton
                    enquiryId={enquiry.id}
                    label={matchingCustomers.length > 0 ? "Create new customer instead" : "Convert to customer"}
                  />
                </>
              )}
            </CardContent>
          </Card>

          <Card className={enquiry.customerId ? undefined : "opacity-70"}>
            <CardHeader><CardTitle className="text-base">Quote</CardTitle></CardHeader>
            <CardContent>
              {enquiry.customerId ? (
                <Button asChild className="w-full">
                  <Link href={`/quotes/new?enquiryId=${enquiry.id}`}>
                    <FileText className="h-4 w-4" /> Create quote
                  </Link>
                </Button>
              ) : (
                <Button type="button" disabled className="w-full">
                  <FileText className="h-4 w-4" /> Create quote — convert to customer first
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
