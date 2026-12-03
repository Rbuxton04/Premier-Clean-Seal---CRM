import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasRole } from "@/lib/permissions";
import { getXeroStatus } from "@/services/xero-connection.service";
import { loadInvoiceLinkPlan } from "@/services/xero-invoice.service";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Card, CardContent } from "@/components/ui/card";
import { LinkInvoicesForm } from "./link-invoices-form";

export const dynamic = "force-dynamic";

/** Phase 2B, section 4.6 -- Admin only, run once after connecting. Reads Xero's sales invoices (paged) on every visit. */
export default async function LinkInvoicesPage() {
  const user = await getCurrentUser();
  if (!hasRole(user, "ADMIN")) redirect("/settings");
  const status = await getXeroStatus();
  if (status.state !== "connected") redirect("/settings/integrations");

  const loaded = await loadInvoiceLinkPlan();
  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings/integrations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to integrations
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Link existing Xero invoices</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Matches CRM invoices that aren&apos;t linked yet to invoices already in {status.connection?.tenantName ?? "Xero"} by invoice number and contact.
          Nothing is linked until you confirm, and nothing is sent unless you select it.
        </p>
      </div>
      <Card className="max-w-4xl">
        <CardContent className="pt-5">
          {loaded.ok ? (
            <>
              <p className="mb-4 text-xs text-muted-foreground">Read {loaded.xeroCount} sales invoice{loaded.xeroCount === 1 ? "" : "s"} from Xero.</p>
              <LinkInvoicesForm plan={loaded.plan} />
            </>
          ) : (
            <p role="alert" className="text-sm text-destructive">Couldn&apos;t read invoices from Xero: {loaded.message}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
