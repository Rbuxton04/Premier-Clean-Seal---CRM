import { BedDouble, Building, Building2, HardHat, Home, Landmark, Hotel, Briefcase } from "lucide-react";
import type { ProspectType } from "@/lib/outreach-rules";
import { prospectTypeLabels } from "@/lib/outreach-rules";

// Phase 4B -- one icon per prospect type (board cards, list, prospect page).
const icons: Record<ProspectType, typeof Hotel> = {
  HOTEL: BedDouble,
  HOTEL_GROUP: Hotel,
  FACILITIES_MANAGER: Briefcase,
  MAIN_CONTRACTOR: HardHat,
  LETTING_AGENT: Home,
  HOUSING_PROVIDER: Building,
  OFFICE_OR_PUBLIC_BUILDING: Landmark,
  OTHER: Building2,
};

export function ProspectTypeIcon({ type, className }: { type: ProspectType; className?: string }) {
  const Icon = icons[type];
  return <Icon className={className} aria-label={prospectTypeLabels[type]} role="img" />;
}
