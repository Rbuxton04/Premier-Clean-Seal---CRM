import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { getAllSectorDefaults } from "@/services/sector-defaults.service";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { SectorDefaultsForm } from "./sector-defaults-form";

export const dynamic = "force-dynamic";

export default async function SectorDefaultsSettingsPage() {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) {
    redirect("/settings");
  }

  try {
    const defaults = await getAllSectorDefaults();
    return (
      <div className="space-y-6">
        <div>
          <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Back to settings
          </Link>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Domestic &amp; commercial defaults</h1>
          <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Each sector can set its own quote terms, deposit, invoice due days, warranty length, and
            marketing reminder. Leave a field blank to fall back to the organisation-wide default
            (Settings above) instead -- invoice due days has no such fallback, so it always needs a
            value. Changing these never rewrites an existing quote, job, or invoice; they only apply
            going forward.
          </p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <SectorDefaultsForm sector="DOMESTIC" defaults={defaults.DOMESTIC} />
          <SectorDefaultsForm sector="COMMERCIAL" defaults={defaults.COMMERCIAL} />
        </div>
      </div>
    );
  } catch {
    return (
      <div className="space-y-3">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Domestic &amp; commercial defaults</h1>
        <Badge variant="warning">Database not connected.</Badge>
      </div>
    );
  }
}
