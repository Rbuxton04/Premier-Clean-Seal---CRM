import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ImportWizard } from "./import-wizard";

export const dynamic = "force-dynamic";

/** Phase 4B, section 3 -- import prospects from a CSV (map columns -> preview with duplicate check -> import). */
export default async function ImportProspectsPage() {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "prospects", "create"))) return <p className="p-4 text-sm">You can&apos;t import prospects.</p>;
  return (
    <div className="space-y-4">
      <div>
        <Link href="/outreach" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to outreach
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Import prospects</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          A CSV from a spreadsheet (in Excel: File → Save As → CSV). Match up the columns, check the duplicates, then import. Everything lands in
          To contact. Business contact details only -- work emails and phone numbers.
        </p>
      </div>
      <ImportWizard />
    </div>
  );
}
