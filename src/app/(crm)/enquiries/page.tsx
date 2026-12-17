import Link from "next/link";
import { Download, ExternalLink } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import type { Sector } from "@prisma/client";
import { listEnquiries, type EnquiryCardItem } from "@/services/enquiry.service";
import { EnquiryBoard } from "./enquiry-board";
import { SectorFilterNotice } from "@/components/sector-filter-notice";
import { getSectorFilter } from "@/lib/sector-filter";

export const dynamic = "force-dynamic";

async function loadEnquiries(sector?: Sector, unknownSource = false, tendersOnly = false): Promise<{ enquiries: EnquiryCardItem[]; dbOnline: boolean }> {
  try {
    const enquiries = await listEnquiries(sector, { unknownSource, tendersOnly });
    return { enquiries, dbOnline: true };
  } catch {
    return { enquiries: [], dbOnline: false };
  }
}

export default async function EnquiriesPage({ searchParams }: { searchParams: { source?: string; tenders?: string } }) {
  const sectorFilter = await getSectorFilter();
  // Phase 4A, section 2 -- "Unknown source" filter, for working through enquiries from before sources existed.
  const unknownOnly = searchParams.source === "unknown";
  // Phase 4B, section 4 -- "Tenders" filter.
  const tendersOnly = !unknownOnly && searchParams.tenders === "1";
  const { enquiries, dbOnline } = await loadEnquiries(sectorFilter ?? undefined, unknownOnly, tendersOnly);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-display text-2xl font-semibold tracking-tight">Enquiries</h1>
          <div className="flex flex-wrap items-center gap-3">
            <a href="/api/enquiries/export" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </a>
            <Link href="/request-quote" target="_blank" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              View public form <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <SectorFilterNotice sector={sectorFilter} />
        <nav className="mt-3 flex flex-wrap gap-2" aria-label="Filter enquiries">
          <Link href="/enquiries" className={`inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium ${!unknownOnly && !tendersOnly ? "border-brand-plum bg-brand-plum text-white" : "hover:bg-accent"}`} aria-current={!unknownOnly && !tendersOnly ? "page" : undefined}>
            All enquiries
          </Link>
          <Link href="/enquiries?source=unknown" className={`inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium ${unknownOnly ? "border-brand-plum bg-brand-plum text-white" : "hover:bg-accent"}`} aria-current={unknownOnly ? "page" : undefined}>
            Unknown source
          </Link>
          <Link href="/enquiries?tenders=1" className={`inline-flex h-9 items-center rounded-full border px-3 text-xs font-medium ${tendersOnly ? "border-brand-plum bg-brand-plum text-white" : "hover:bg-accent"}`} aria-current={tendersOnly ? "page" : undefined}>
            Tenders
          </Link>
        </nav>
      </div>

      {!dbOnline && (
        <Badge variant="warning">
          Database not connected — set DATABASE_URL, then run: npx prisma migrate dev &amp;&amp; npm run db:seed
        </Badge>
      )}

      {dbOnline && (
        enquiries.length === 0 && unknownOnly ? (
          <p className="text-sm text-muted-foreground">Every enquiry has a source. Nice.</p>
        ) : enquiries.length === 0 && tendersOnly ? (
          <p className="text-sm text-muted-foreground">No tenders yet. Tick &quot;This is a tender&quot; on a commercial enquiry, or give it the &quot;Tender / portal&quot; source.</p>
        ) : enquiries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No enquiries yet. Share the <Link href="/request-quote" className="text-primary underline">public quote form</Link> to start filling this board.
          </p>
        ) : (
          <EnquiryBoard key={unknownOnly ? "unknown" : tendersOnly ? "tenders" : "all"} initialEnquiries={enquiries} />
        )
      )}
    </div>
  );
}
