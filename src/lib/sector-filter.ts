import { cookies } from "next/headers";
import type { Sector } from "@prisma/client";
import { SECTOR_COOKIE_NAME, type SectorCookieValue } from "./sector";

// Top-bar sector switch (Sector Phase 1, section 2) -- server-readable via
// a plain cookie, so every server component/service call can filter
// without threading client state through props.
//
// Kept in its own file, separate from sector.ts's pure exports (colours,
// labels, mapPropertyTypeToSector): this one imports next/headers, which
// Next.js's bundler refuses to include in any file reachable from a
// Client Component -- several Client Components import sector.ts
// directly (e.g. for sectorColours), so next/headers can never live
// there too.

/** Server-only -- reads the top-bar switch's cookie. null means "All" (no filter); otherwise the Sector every list/service call should be filtered to. */
export async function getSectorFilter(): Promise<Sector | null> {
  const value = await getSectorCookieValue();
  if (value === "domestic") return "DOMESTIC";
  if (value === "commercial") return "COMMERCIAL";
  return null;
}

/** The raw cookie value, for rendering the switch itself (which segment is active) -- getSectorFilter() above is what every list/service call should use instead. */
export async function getSectorCookieValue(): Promise<SectorCookieValue> {
  const store = await cookies();
  const value = store.get(SECTOR_COOKIE_NAME)?.value;
  return value === "domestic" || value === "commercial" ? value : "all";
}
