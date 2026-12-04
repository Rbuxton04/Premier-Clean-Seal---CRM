import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { listLeadSources, getPartnerQuietDays } from "@/services/lead-source.service";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LeadSourceEditor, QuietDaysForm } from "./lead-source-editor";

export const dynamic = "force-dynamic";

/** Phase 4A, section 2 -- Settings -> Lead sources. Admin only. */
export default async function LeadSourcesPage() {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN"])) redirect("/settings");
  const [sources, quietDays] = await Promise.all([listLeadSources(), getPartnerQuietDays()]);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to settings
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Lead sources</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Where enquiries come from. Name them however you like -- &quot;Counts as&quot; decides how each one is grouped in reports, and whether
          the enquiry page asks for a referral partner or a referring customer. Switching a source off keeps it on old enquiries.
        </p>
      </div>

      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle className="text-base">Sources</CardTitle>
          <CardDescription>Shown in this order in the Source picker. Public website enquiries with nothing chosen get the first active &quot;Website form&quot; source.</CardDescription>
        </CardHeader>
        <CardContent>
          <LeadSourceEditor sources={sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind, active: s.active, enquiryCount: s.enquiryCount }))} />
        </CardContent>
      </Card>

      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle className="text-base">Partners gone quiet</CardTitle>
          <CardDescription>
            An Active <Link href="/partners" className="text-primary underline">referral partner</Link> with no referral for this long gets one
            &quot;catch up with&quot; follow-up for an Admin. Never more than one open at a time per partner.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QuietDaysForm initial={quietDays} />
        </CardContent>
      </Card>
    </div>
  );
}
