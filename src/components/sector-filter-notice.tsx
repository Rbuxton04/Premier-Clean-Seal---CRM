"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { sectorLabels, type Sector } from "@/lib/sector";
import { setSectorFilterAction } from "@/components/shell/sector-switch-actions";

/**
 * The slim "Showing commercial work only - Show all" notice under a page
 * title (Sector Phase 1, section 2.4) -- every page the top-bar switch
 * filters renders this with whatever getSectorFilter() returned
 * server-side, so the owner is never left wondering why something's
 * missing. Null (the "All" state) renders nothing.
 */
export function SectorFilterNotice({ sector }: { sector: Sector | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (!sector) return null;

  function showAll() {
    startTransition(async () => {
      await setSectorFilterAction("all");
      router.refresh();
    });
  }

  return (
    <p className="text-xs text-muted-foreground">
      Showing {sectorLabels[sector].toLowerCase()} work only -{" "}
      <button type="button" onClick={showAll} disabled={pending} className="underline hover:text-foreground">
        Show all
      </button>
    </p>
  );
}
