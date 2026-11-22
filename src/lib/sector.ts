import type { PropertyType, Sector } from "@prisma/client";

export type { Sector };

export const sectors = ["DOMESTIC", "COMMERCIAL"] as const;

export const sectorLabels: Record<Sector, string> = { DOMESTIC: "Domestic", COMMERCIAL: "Commercial" };
export const sectorShortLabels: Record<Sector, string> = { DOMESTIC: "D", COMMERCIAL: "C" };

// Two accessible sector colours, defined once -- distinct from job status
// colours (slate/blue/amber/green/red) and the rotating per-technician
// palette, and from the brand plum accent. Both pass WCAG AA contrast on
// white; the dark variants are tuned for the dark sidebar/background.
// hex is for inline map-pin styling (Mapbox markers can't take Tailwind
// classes); the class strings are for badges/chips/stripes everywhere else.
export const sectorColours: Record<Sector, { textClass: string; bgClass: string; darkClass: string; hex: string; hexDark: string }> = {
  DOMESTIC: {
    textClass: "text-teal-700",
    bgClass: "bg-teal-100",
    darkClass: "dark:text-teal-300 dark:bg-teal-900/40",
    hex: "#0F766E",
    hexDark: "#5EEAD4",
  },
  COMMERCIAL: {
    textClass: "text-orange-700",
    bgClass: "bg-orange-100",
    darkClass: "dark:text-orange-300 dark:bg-orange-900/40",
    hex: "#C2410C",
    hexDark: "#FDBA74",
  },
};

/** Full bordered block styling (background + border + text), matching jobStatusBlockClass's own convention in validators/job.ts -- used by the calendar's "colour by sector" mode. */
export const sectorBlockClass: Record<Sector, string> = {
  DOMESTIC: "bg-teal-100 border-teal-300 text-teal-900 dark:bg-teal-900/30 dark:border-teal-700 dark:text-teal-200",
  COMMERCIAL: "bg-orange-100 border-orange-300 text-orange-900 dark:bg-orange-900/30 dark:border-orange-700 dark:text-orange-200",
};

const COMMERCIAL_PROPERTY_TYPES: readonly PropertyType[] = ["COMMERCIAL", "HOTEL", "OFFICE", "HOSPITAL"];

/**
 * Maps a PropertyType to a Sector (Sector Phase 1 brief, section 1.3):
 * RESIDENTIAL -> DOMESTIC; COMMERCIAL/HOTEL/OFFICE/HOSPITAL -> COMMERCIAL;
 * OTHER -> the linked customer's sector, or DOMESTIC if there's no
 * customer. Pure -- no imports, no DB -- so every live create path can
 * call it directly, and the migration's hand-written backfill SQL mirrors
 * this exact logic (see that migration's own comment) since SQL can't call
 * back into application code.
 */
export function mapPropertyTypeToSector(propertyType: PropertyType, customerSector?: Sector | null): Sector {
  if (propertyType === "RESIDENTIAL") return "DOMESTIC";
  if (propertyType === "OTHER") return customerSector ?? "DOMESTIC";
  if (COMMERCIAL_PROPERTY_TYPES.includes(propertyType)) return "COMMERCIAL";
  return "DOMESTIC";
}

export const SECTOR_COOKIE_NAME = "pcs_sector";
export type SectorCookieValue = "all" | "domestic" | "commercial";
