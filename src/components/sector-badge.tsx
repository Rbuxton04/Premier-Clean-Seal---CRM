import { sectorColours, sectorLabels, sectorShortLabels, type Sector } from "@/lib/sector";
import { cn } from "@/lib/utils";

/**
 * The small "D"/"C" chip shown in every customer/enquiry/quote/job/invoice
 * list and detail header (Sector Phase 1, section 1.7) -- the full word on
 * hover via a native title. Presentational only; this file imports no
 * server-only code (src/lib/sector.ts's getSectorFilter is a separate
 * named export that this never touches), so it's safe from both Server and
 * Client Components.
 */
export function SectorBadge({ sector, className }: { sector: Sector; className?: string }) {
  const colours = sectorColours[sector];
  return (
    <span
      title={sectorLabels[sector]}
      className={cn(
        "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
        colours.textClass,
        colours.bgClass,
        colours.darkClass,
        className
      )}
    >
      {sectorShortLabels[sector]}
    </span>
  );
}
