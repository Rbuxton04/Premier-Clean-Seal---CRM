import { prospectTypes, type ProspectType } from "@/lib/outreach-rules";
import type { ProspectFilters } from "@/services/prospect.service";

// Phase 4B, section 3 -- the board/list filters as GET params, shared by the
// page and the CSV export so an export matches what is on screen.
export type OutreachSearch = { type?: string; region?: string; owner?: string; needs?: string; q?: string; view?: string; sort?: string; dir?: string };

export function filtersFrom(sp: OutreachSearch): ProspectFilters {
  return {
    type: prospectTypes.find((t) => t === sp.type) as ProspectType | undefined,
    region: sp.region || undefined,
    ownerId: sp.owner || undefined,
    needsAction: sp.needs === "1",
    q: sp.q || undefined,
  };
}
