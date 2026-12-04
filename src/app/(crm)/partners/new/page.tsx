import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listCustomers } from "@/services/customer.service";
import { PartnerForm } from "../partner-form";

export const dynamic = "force-dynamic";

export default async function NewPartnerPage() {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "partners", "create"))) return <p className="p-4 text-sm">You can&apos;t add partners.</p>;
  const customers = await listCustomers();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/partners" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to partners
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Add referral partner</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
      </div>
      <Card>
        <CardContent className="pt-5">
          <PartnerForm mode="create" customers={customers.map((c) => ({ id: c.id, name: c.name }))} />
        </CardContent>
      </Card>
    </div>
  );
}
