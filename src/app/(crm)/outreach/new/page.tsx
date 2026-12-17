import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listAssignees } from "@/services/follow-up.service";
import { prefillFromHotelGroup, prefillFromHotelProperty, type HotelProspectPrefill } from "@/services/prospect.service";
import { emptyProspect, ProspectForm, type ProspectFormValues } from "../prospect-form";

export const dynamic = "force-dynamic";

function fromPrefill(p: HotelProspectPrefill): ProspectFormValues {
  return {
    ...emptyProspect,
    name: p.name,
    type: p.type,
    town: p.town ?? "",
    region: p.region ?? "",
    postcode: p.postcode ?? "",
    rooms: p.rooms != null ? String(p.rooms) : "",
    hotelPropertyId: p.hotelPropertyId ?? "",
    hotelGroupId: p.hotelGroupId ?? "",
    source: "Hotels list",
    contactName: p.contact?.name ?? "",
    contactRole: p.contact?.role ?? "",
    contactEmail: p.contact?.email ?? "",
    contactPhone: p.contact?.phone ?? "",
  };
}

export default async function NewProspectPage({ searchParams }: { searchParams: { hotelPropertyId?: string; hotelGroupId?: string } }) {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "prospects", "create"))) return <p className="p-4 text-sm">You can&apos;t add prospects.</p>;

  const prefill = searchParams.hotelPropertyId
    ? await prefillFromHotelProperty(searchParams.hotelPropertyId)
    : searchParams.hotelGroupId
      ? await prefillFromHotelGroup(searchParams.hotelGroupId)
      : null;
  // Never a second prospect for the same hotel / group.
  if (prefill?.existing) redirect(`/outreach/${prefill.existing.id}?from=hotel`);
  const owners = await listAssignees();
  const back = searchParams.hotelPropertyId ? `/properties/${searchParams.hotelPropertyId}` : searchParams.hotelGroupId ? `/properties/groups/${searchParams.hotelGroupId}` : "/outreach";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href={back} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">New prospect</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
      </div>
      {prefill?.hasCustomer && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm dark:border-amber-700 dark:bg-amber-950/40">
          {prefill.type === "HOTEL" ? "This hotel is" : "A hotel in this group is"} already linked to a customer — make sure this isn&apos;t someone you already work for.
        </p>
      )}
      <Card>
        <CardContent className="pt-5">
          <ProspectForm mode="create" initial={prefill ? fromPrefill(prefill) : emptyProspect} owners={owners} hotelLabel={prefill ? prefill.name : null} />
        </CardContent>
      </Card>
    </div>
  );
}
