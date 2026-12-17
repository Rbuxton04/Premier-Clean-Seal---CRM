import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { getOutreachSettings } from "@/services/prospect.service";
import { OutreachSettingsForm } from "./outreach-settings-form";

export const dynamic = "force-dynamic";

/** Phase 4B, section 3 -- Settings -> Outreach. Admin/Office. */
export default async function OutreachSettingsPage() {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) redirect("/settings");
  const settings = await getOutreachSettings();
  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to settings
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Outreach</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          How the email-then-call rhythm works, the email wording you start from, and optional weekly targets. Nothing here sends anything:
          templates are copied into your own email, and you log it once you&apos;ve sent it.
        </p>
      </div>
      <OutreachSettingsForm initial={{ callAfterDays: settings.callAfterDays, templates: settings.templates, targets: settings.targets }} />
    </div>
  );
}
