import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { isEmailConfigured } from "@/lib/messaging/email";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { getQuoteFollowUpSettings } from "@/services/quote-follow-up.service";
import { QuoteFollowUpForm } from "./quote-follow-up-form";

export const dynamic = "force-dynamic";

/** Phase 4A, section 4 -- Settings -> Quote follow-ups. Admin/Office. */
export default async function QuoteFollowUpSettingsPage() {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) redirect("/settings");
  const settings = await getQuoteFollowUpSettings();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to settings
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Quote follow-ups</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          What happens after a quote goes out and the customer hasn&apos;t replied. Runs once a day. Applies to quotes first sent on or after{" "}
          {settings.from.toLocaleDateString("en-GB")}; older quotes can still be chased by hand from the quote page.
        </p>
        {!isEmailConfigured() && <Badge variant="warning" className="mt-2">Email isn&apos;t set up yet (RESEND_API_KEY) -- email steps won&apos;t send until it is. Call reminders still work.</Badge>}
      </div>
      <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
        <QuoteFollowUpForm sector="DOMESTIC" steps={settings.DOMESTIC} />
        <QuoteFollowUpForm sector="COMMERCIAL" steps={settings.COMMERCIAL} />
      </div>
    </div>
  );
}
