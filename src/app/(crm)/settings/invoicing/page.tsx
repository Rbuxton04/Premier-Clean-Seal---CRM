import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { getOrgSettings } from "@/lib/settings";
import { getAllSectorDefaults } from "@/services/sector-defaults.service";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { InvoicingSettingsForm } from "./invoicing-settings-form";
import { ChaserSettingsForm } from "./chaser-settings-form";

export const dynamic = "force-dynamic";

/**
 * One Settings hub for everything Phase 2A adds: day rate (section 2),
 * business/CIS details (section 4), bank details and overdue reminders
 * (section 5) -- each section adds its own card to this same page rather
 * than spawning a separate Settings route per section.
 */
export default async function InvoicingSettingsPage() {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) {
    redirect("/settings");
  }

  try {
    const [org, sectorDefaults] = await Promise.all([getOrgSettings(), getAllSectorDefaults()]);
    return (
      <div className="space-y-6">
        <div>
          <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Back to settings
          </Link>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Invoicing</h1>
          <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        </div>
        <InvoicingSettingsForm
          defaults={{
            dayRatePerOperativeGbp: org.dayRatePerOperativeGbp != null ? Number(org.dayRatePerOperativeGbp) : null,
            minMetresPerOperative: org.minMetresPerOperative,
            legalName: org.legalName,
            companyNumber: org.companyNumber,
            registeredOffice: org.registeredOffice,
            utr: org.utr,
            cisStatus: org.cisStatus,
            vatRegistered: org.vatRegistered,
            reverseChargeWording: org.reverseChargeWording,
            bankAccountName: org.bankAccountName,
            bankSortCode: org.bankSortCode,
            bankAccountNumber: org.bankAccountNumber,
            paymentInstructions: org.paymentInstructions,
          }}
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <ChaserSettingsForm sector="DOMESTIC" enabled={sectorDefaults.DOMESTIC.chasersEnabled} steps={sectorDefaults.DOMESTIC.chaserSteps ?? []} />
          <ChaserSettingsForm sector="COMMERCIAL" enabled={sectorDefaults.COMMERCIAL.chasersEnabled} steps={sectorDefaults.COMMERCIAL.chaserSteps ?? []} />
        </div>
      </div>
    );
  } catch {
    return (
      <div className="space-y-3">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Invoicing</h1>
        <Badge variant="warning">Database not connected.</Badge>
      </div>
    );
  }
}
