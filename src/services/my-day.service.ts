import type { Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { nonWorkingReason, toIsoDate, type IsoDate } from "@/lib/crew-capacity";
import { dayNumbers } from "@/lib/crew-booking";
import { getCrewSettings, listAbsences } from "@/services/crew.service";
import { listMyDayLabour } from "@/services/labour.service";

// Phase 3, section 5 -- everything the /my-day phone view needs for one
// operative and one date, in one call. Cards come from that day's
// JobBooking rows for the user, ordered by start time.

export type MyDayCard = {
  bookingId: string;
  jobId: string;
  jobNumber: string;
  status: string;
  sector: Sector;
  startTime: string | null;
  endTime: string | null;
  day: number;
  of: number;
  others: string[];
  isLead: boolean;
  customerName: string;
  address: string | null;
  mapsUrl: string | null;
  /** Hotel site contact first, else the customer. */
  phones: Array<{ label: string; number: string }>;
  notes: string | null;
  internalNotes: string | null;
  accessNotes: string | null;
  poNumber: string | null;
  /** Hotel sealant on file and colours used on earlier jobs at the same address. */
  materialNotes: string[];
  photoCount: number;
  drawings: Array<{ id: string; name: string }>;
  labour: { startedAt: Date | null; finishedAt: Date | null; hours: number } | null;
};

export type MyDay = {
  date: IsoDate;
  cards: MyDayCard[];
  /** "You're on holiday" / "Bank holiday (Christmas Day)" etc. */
  banners: string[];
  workingDayHours: number;
};

function dateOnly(d: IsoDate): Date {
  return new Date(`${d}T00:00:00.000Z`);
}

function telHref(n: string): string {
  return n.replace(/[^\d+]/g, "");
}

export async function getMyDay(userId: string, date: IsoDate): Promise<MyDay> {
  const [bookings, settings, absences, labour] = await Promise.all([
    db.jobBooking.findMany({
      where: { organisationId: ORG_ID, userId, date: dateOnly(date), job: { deletedAt: null, customer: { deletedAt: null }, status: { not: "CANCELLED" } } },
      select: {
        id: true, jobId: true, startTime: true, endTime: true,
        job: {
          select: {
            id: true, jobNumber: true, status: true, sector: true, notes: true, internalNotes: true, poNumber: true, technicianId: true, customerId: true, propertyId: true,
            customer: { select: { name: true, phone: true } },
            property: { select: { addressLine1: true, addressLine2: true, city: true, postcode: true, notes: true, latitude: true, longitude: true } },
            roomVisits: { select: { room: { select: { propertyId: true } } }, take: 1 },
            _count: { select: { files: { where: { kind: "PHOTO" } } } },
          },
        },
      },
    }),
    getCrewSettings(),
    listAbsences(date, date, userId),
    listMyDayLabour(userId, date),
  ]);

  const banners: string[] = [];
  for (const a of absences) banners.push(a.kind === "HOLIDAY" ? "You're on holiday today." : a.kind === "TRAINING" ? "You're on training today." : "You're marked unavailable today.");
  const nw = nonWorkingReason(date, settings, settings.bankHolidayTitles[date]);
  if (nw) banners.push(nw === "Not a working day" ? "This isn't a normal working day." : `${nw}.`);

  const jobIds = Array.from(new Set(bookings.map((b) => b.jobId)));
  if (jobIds.length === 0) return { date, cards: [], banners, workingDayHours: settings.workingDayHours };

  const [allBookings, takeoffs, hotelsByVisit, hotelsByCustomer] = await Promise.all([
    db.jobBooking.findMany({ where: { jobId: { in: jobIds } }, select: { jobId: true, date: true, userId: true, user: { select: { name: true } } } }),
    db.takeoff.findMany({ where: { jobId: { in: jobIds } }, select: { id: true, name: true, jobId: true }, orderBy: { createdAt: "asc" } }),
    db.hotelProperty.findMany({
      where: { id: { in: bookings.map((b) => b.job.roomVisits[0]?.room.propertyId).filter((x): x is string => !!x) } },
      select: { id: true, customerId: true, postcode: true, siteContactName: true, siteContactRole: true, siteContactPhone: true, accessNotes: true, sealantBrand: true, sealantColour: true },
    }),
    db.hotelProperty.findMany({
      where: { organisationId: ORG_ID, customerId: { in: bookings.map((b) => b.job.customerId) } },
      select: { id: true, customerId: true, postcode: true, siteContactName: true, siteContactRole: true, siteContactPhone: true, accessNotes: true, sealantBrand: true, sealantColour: true },
    }),
  ]);

  // Colours used on earlier completed jobs at the same address.
  const propertyIds = Array.from(new Set(bookings.map((b) => b.job.propertyId).filter((x): x is string => !!x)));
  const priorUsage = propertyIds.length
    ? await db.materialUsage.findMany({
        where: { job: { propertyId: { in: propertyIds }, id: { notIn: jobIds }, deletedAt: null, status: "COMPLETED" } },
        select: { job: { select: { propertyId: true } }, product: { select: { manufacturer: true, name: true, colour: true } } },
        orderBy: { id: "desc" },
        take: 50,
      })
    : [];

  const cards: MyDayCard[] = bookings.map((b) => {
    const j = b.job;
    const numbers = dayNumbers(allBookings.filter((x) => x.jobId === j.id).map((x) => ({ jobId: x.jobId, date: toIsoDate(x.date), userId: x.userId })));
    const others = allBookings.filter((x) => x.jobId === j.id && toIsoDate(x.date) === date && x.userId && x.userId !== userId).map((x) => x.user?.name ?? "Unknown");
    const visitHotelId = j.roomVisits[0]?.room.propertyId;
    const hotel =
      hotelsByVisit.find((h) => h.id === visitHotelId) ??
      hotelsByCustomer.find((h) => h.customerId === j.customerId && (!j.property || h.postcode.replace(/\s/g, "").toUpperCase() === j.property.postcode.replace(/\s/g, "").toUpperCase())) ??
      null;
    const phones: MyDayCard["phones"] = [];
    if (hotel?.siteContactPhone) phones.push({ label: `Site contact${hotel.siteContactName ? `: ${hotel.siteContactName}` : ""}${hotel.siteContactRole ? ` (${hotel.siteContactRole})` : ""}`, number: telHref(hotel.siteContactPhone) });
    if (j.customer.phone) phones.push({ label: `Customer: ${j.customer.name}`, number: telHref(j.customer.phone) });
    const p = j.property;
    const address = p ? [p.addressLine1, p.addressLine2, p.city, p.postcode].filter(Boolean).join(", ") : null;
    const mapsUrl = p
      ? p.latitude != null && p.longitude != null
        ? `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`
        : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address ?? "")}`
      : null;
    const materialNotes: string[] = [];
    if (hotel?.sealantBrand || hotel?.sealantColour) materialNotes.push(`Site sealant: ${[hotel.sealantBrand, hotel.sealantColour].filter(Boolean).join(" ")}`);
    const prior = Array.from(new Set(priorUsage.filter((u) => u.job.propertyId === j.propertyId).map((u) => `${u.product.manufacturer} ${u.product.name} — ${u.product.colour}`))).slice(0, 3);
    if (prior.length) materialNotes.push(`Used here before: ${prior.join("; ")}`);
    const lab = labour.find((l) => l.jobId === j.id);
    return {
      bookingId: b.id,
      jobId: j.id,
      jobNumber: j.jobNumber,
      status: j.status,
      sector: j.sector,
      startTime: b.startTime,
      endTime: b.endTime,
      ...(numbers[date] ?? { day: 1, of: 1 }),
      others,
      isLead: j.technicianId === userId,
      customerName: j.customer.name,
      address,
      mapsUrl,
      phones,
      notes: j.notes,
      internalNotes: j.internalNotes,
      accessNotes: [hotel?.accessNotes, p?.notes].filter(Boolean).join("\n") || null,
      poNumber: j.sector === "COMMERCIAL" ? j.poNumber : null,
      materialNotes,
      photoCount: j._count.files,
      drawings: takeoffs.filter((t) => t.jobId === j.id).map((t) => ({ id: t.id, name: t.name })),
      labour: lab ? { startedAt: lab.startedAt, finishedAt: lab.finishedAt, hours: lab.hours } : null,
    };
  });
  cards.sort((a, b) => (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") || a.jobNumber.localeCompare(b.jobNumber));
  return { date, cards, banners, workingDayHours: settings.workingDayHours };
}

/** True when the user has a booking on this job on this date (Start/Finish need one). */
export async function isBookedOn(jobId: string, userId: string, date: IsoDate): Promise<boolean> {
  return (await db.jobBooking.count({ where: { organisationId: ORG_ID, jobId, userId, date: dateOnly(date) } })) > 0;
}
