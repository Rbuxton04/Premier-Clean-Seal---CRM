import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { isEmailConfigured } from "@/lib/messaging/email";
import { isSmsConfigured } from "@/lib/messaging/sms";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { getReviewSettings } from "@/services/review-request.service";
import { ReviewSettingsForm } from "./review-settings-form";

export const dynamic = "force-dynamic";

/** Phase 4A, section 5 -- Settings -> Reviews. Admin/Office. */
export default async function ReviewSettingsPage() {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) redirect("/settings");
  const s = await getReviewSettings();
  const emailConfigured = isEmailConfigured();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to settings
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Reviews</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Ask customers for a Google review after a completed job. Off until you switch it on. Results are on the <Link href="/marketing" className="text-primary underline">Marketing</Link> page.
        </p>
        {!emailConfigured && <Badge variant="warning" className="mt-2">Email isn&apos;t set up yet (RESEND_API_KEY) -- requests won&apos;t send until it is.</Badge>}
      </div>
      <ReviewSettingsForm
        initial={{
          reviewLink: s.reviewLink ?? "",
          delayDays: s.delayDays,
          emailSubject: s.emailSubject,
          emailBody: s.emailBody,
          smsBody: s.smsBody ?? "",
          reminderEnabled: s.reminderEnabled,
          domestic: s.sectors.DOMESTIC.enabled,
          commercial: s.sectors.COMMERCIAL.enabled,
        }}
        smsConfigured={isSmsConfigured()}
        emailConfigured={emailConfigured}
        enabledAt={{ DOMESTIC: s.sectors.DOMESTIC.enabledAt?.toISOString() ?? null, COMMERCIAL: s.sectors.COMMERCIAL.enabledAt?.toISOString() ?? null }}
      />
    </div>
  );
}
