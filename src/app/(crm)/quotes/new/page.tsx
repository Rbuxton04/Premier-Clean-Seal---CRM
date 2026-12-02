import Link from "next/link";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { listCustomers } from "@/services/customer.service";
import { listProductOptions } from "@/services/property.service";
import { buildDraftFromEnquiry } from "@/services/quote.service";
import { buildDraftFromTakeoff } from "@/services/takeoff.service";
import { getOrgSettings } from "@/lib/settings";
import { getAllSectorDefaults } from "@/services/sector-defaults.service";
import { QuoteBuilder } from "../quote-builder";

export const dynamic = "force-dynamic";

export default async function NewQuotePage({ searchParams }: { searchParams: { enquiryId?: string; takeoffId?: string } }) {
  const [customers, products, org, sectorDefaults] = await Promise.all([
    listCustomers(),
    listProductOptions(),
    getOrgSettings(),
    getAllSectorDefaults(),
  ]);

  let initial = {
    customerId: "",
    enquiryId: undefined as string | undefined,
    scopeOfWorks: "",
    terms: "",
    warrantyMonths: org.defaultWarrantyMonths,
    sector: "DOMESTIC" as "DOMESTIC" | "COMMERCIAL",
    lineItems: [{ description: "", quantity: 1, unit: "each", unitPrice: 0 }],
  };

  if (searchParams.enquiryId) {
    const draft = await buildDraftFromEnquiry(searchParams.enquiryId);
    if (!draft) {
      return (
        <div className="space-y-4">
          <h1 className="font-display text-2xl font-semibold tracking-tight">New quote</h1>
          <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
          <p className="text-sm text-muted-foreground">
            This enquiry needs to be converted to a customer before a quote can be created.{" "}
            <Link href={`/enquiries/${searchParams.enquiryId}`} className="text-primary underline">Back to enquiry</Link>
          </p>
        </div>
      );
    }
    initial = draft;
  } else if (searchParams.takeoffId) {
    const draft = await buildDraftFromTakeoff(searchParams.takeoffId);
    if (!draft) {
      return (
        <div className="space-y-4">
          <h1 className="font-display text-2xl font-semibold tracking-tight">New quote</h1>
          <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
          <p className="text-sm text-muted-foreground">
            That takeoff couldn&apos;t be found.{" "}
            <Link href="/drawings" className="text-primary underline">Back to Drawings</Link>
          </p>
        </div>
      );
    }
    initial = { ...draft, enquiryId: undefined };
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">New quote</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        {searchParams.takeoffId && (
          <p className="mt-1 text-xs text-muted-foreground">Prefilled from a plan takeoff -- pick a customer if one isn&apos;t set, then edit freely before creating.</p>
        )}
      </div>
      <QuoteBuilder
        mode="create"
        customers={customers}
        products={products}
        org={{
          vatRegistered: org.vatRegistered,
          vatRatePercent: Number(org.vatRatePercent),
          defaultWarrantyMonths: org.defaultWarrantyMonths,
          dayRatePerOperativeGbp: org.dayRatePerOperativeGbp != null ? Number(org.dayRatePerOperativeGbp) : null,
          minMetresPerOperative: org.minMetresPerOperative,
        }}
        initial={initial}
        takeoffId={searchParams.takeoffId}
        sectorDefaults={{
          DOMESTIC: { quoteTerms: sectorDefaults.DOMESTIC.quoteTerms, depositPercent: sectorDefaults.DOMESTIC.depositPercent },
          COMMERCIAL: { quoteTerms: sectorDefaults.COMMERCIAL.quoteTerms, depositPercent: sectorDefaults.COMMERCIAL.depositPercent },
        }}
      />
    </div>
  );
}
