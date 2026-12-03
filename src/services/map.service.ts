import type { Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { geocodeAddress, isWithinGB } from "@/services/geocode.service";

// Explicit hand-written return types — see the Prisma typing note in
// customer.service.ts.
export type MapJobItem = {
  id: string;
  jobNumber: string;
  status: string;
  scheduledStart: Date | null;
  sector: Sector;
  customer: { id: string; name: string };
  property: {
    id: string;
    addressLine1: string;
    addressLine2: string | null;
    city: string | null;
    postcode: string;
    latitude: number | null;
    longitude: number | null;
  } | null;
  technician: { id: string; name: string } | null;
};

/**
 * Phase 3: a job is on the map for a date when it has a JobBooking that
 * day -- so every day of a multi-day job shows, not just the first. With a
 * technicianId, only jobs that operative is booked on that day (lead or
 * not), and the pin is coloured/labelled for them.
 */
export async function listJobsForMap(dateISO: string, technicianId?: string, sector?: Sector): Promise<MapJobItem[]> {
  const date = new Date(`${dateISO.slice(0, 10)}T00:00:00.000Z`);
  const rows = await db.job.findMany({
    where: {
      organisationId: ORG_ID,
      deletedAt: null,
      customer: { deletedAt: null },
      status: { not: "CANCELLED" },
      bookings: { some: { date, ...(technicianId ? { userId: technicianId } : {}) } },
      ...(sector ? { sector } : {}),
    },
    include: {
      customer: { select: { id: true, name: true } },
      property: {
        select: { id: true, addressLine1: true, addressLine2: true, city: true, postcode: true, latitude: true, longitude: true },
      },
      technician: { select: { id: true, name: true } },
      bookings: { where: { date }, select: { userId: true, startTime: true, user: { select: { id: true, name: true } } } },
    },
    orderBy: { scheduledStart: "asc" },
  });
  const items = rows.map(({ bookings, ...job }) => {
    const mine = technicianId ? bookings.find((b) => b.userId === technicianId) : undefined;
    const startTime = (mine ?? bookings.find((b) => b.startTime))?.startTime ?? null;
    const technician = mine?.user ?? job.technician ?? bookings.find((b) => b.user)?.user ?? null;
    return { item: { ...job, technician } as MapJobItem, startTime };
  });
  // That day's start time, not the job's first-day start, orders the stops.
  items.sort((a, b) => (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99"));
  return items.map((i) => i.item);
}

/**
 * Returns a property's cached lat/lng, geocoding and persisting it on demand
 * if it hasn't been looked up before. This is the only place a Property
 * should ever be geocoded — every other caller goes through here so an
 * address is never charged against the Mapbox free tier more than once.
 */
export async function ensurePropertyGeocoded(propertyId: string): Promise<{ latitude: number; longitude: number } | null> {
  const property = await db.property.findUnique({ where: { id: propertyId } });
  if (!property) return null;
  if (property.latitude != null && property.longitude != null) {
    return { latitude: property.latitude, longitude: property.longitude };
  }

  const address = [property.addressLine1, property.city, property.postcode, "UK"].filter(Boolean).join(", ");
  const geocoded = await geocodeAddress(address);
  if (!geocoded) return null;

  await db.property.update({
    where: { id: propertyId },
    data: { latitude: geocoded.latitude, longitude: geocoded.longitude },
  });
  return geocoded;
}

export type RegeocodeSummary = { checked: number; fixed: number; unresolved: number };

/**
 * Finds every property in the org with no cached coordinates, or with
 * coordinates that fall outside Great Britain (a sign of a bad match from
 * before the proximity/bbox fix in geocode.service.ts), and re-geocodes them
 * from scratch. Safe to run repeatedly — properties already placed
 * correctly are left untouched, so it never burns Mapbox quota on addresses
 * that are already right.
 */
export async function regeocodeBadProperties(): Promise<RegeocodeSummary> {
  const properties = await db.property.findMany({
    where: { customer: { organisationId: ORG_ID, deletedAt: null }, deletedAt: null },
    select: { id: true, addressLine1: true, city: true, postcode: true, latitude: true, longitude: true },
  });

  const bad = properties.filter((p) => p.latitude == null || p.longitude == null || !isWithinGB(p.latitude, p.longitude));

  let fixed = 0;
  for (const property of bad) {
    const address = [property.addressLine1, property.city, property.postcode, "UK"].filter(Boolean).join(", ");
    const geocoded = await geocodeAddress(address);
    if (!geocoded) continue;
    await db.property.update({ where: { id: property.id }, data: { latitude: geocoded.latitude, longitude: geocoded.longitude } });
    fixed++;
  }

  return { checked: bad.length, fixed, unresolved: bad.length - fixed };
}
