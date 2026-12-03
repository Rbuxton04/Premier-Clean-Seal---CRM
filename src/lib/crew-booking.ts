// Phase 3, section 2 -- the rules behind JobBooking, pure (no DB, no Next)
// so the services, the calendar and scripts/check-crew-booking.mjs share
// them: how bookings map onto Job.scheduledStart/End/lead, day numbering,
// warnings, whole-job shifts, "same crew every day", and UK wall-clock
// time <-> UTC. Import-free like every pure module here: anything that
// depends on the working pattern (src/lib/crew-capacity.ts) is passed in.

type IsoDate = string; // "YYYY-MM-DD"
type AbsenceSpan = { userId: string; startDate: IsoDate; endDate: IsoDate; kind?: string };

export type BookingLite = { id?: string; jobId: string; date: IsoDate; userId: string | null; startTime?: string | null; endTime?: string | null; createdAt?: Date };

const UK_TZ = "Europe/London";
export const DEFAULT_START_TIME = "09:00";

export function isHhMm(v: unknown): v is string {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

/** Minutes the UK is ahead of UTC at a given instant (0 in winter, 60 in summer). */
function ukOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: UK_TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}

/** A UK wall-clock date + "HH:MM" as the real instant (handles GMT/BST). */
export function ukWallTimeToDate(date: IsoDate, hhmm: string): Date {
  const naive = new Date(`${date}T${hhmm}:00.000Z`);
  const first = new Date(naive.getTime() - ukOffsetMinutes(naive) * 60000);
  // Re-check at the corrected instant (matters only within an hour of a clock change).
  return new Date(naive.getTime() - ukOffsetMinutes(first) * 60000);
}

/** The UK calendar date and "HH:MM" of an instant. */
export function dateToUkWallTime(d: Date): { date: IsoDate; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: UK_TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

function addMinutesToHhMm(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const total = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + minutes));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function byDateThenCreated(a: BookingLite, b: BookingLite): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0);
}

export type SchedulePlan = { scheduledStart: Date | null; scheduledEnd: Date | null; leadUserId: string | null };

/**
 * What Job.scheduledStart/scheduledEnd/technicianId should be, given its
 * bookings. Start = earliest date at its start time (or the job's existing
 * time of day, else 09:00); end = latest date at its end time (or the
 * existing end time of day, else start + default duration). Lead: kept if
 * still booked, else the first named operative booked; with no bookings at
 * all the job is unscheduled and the lead is left as it was.
 */
export function planScheduleFromBookings(
  bookings: BookingLite[],
  current: { scheduledStart: Date | null; scheduledEnd: Date | null; leadUserId: string | null },
  defaultDurationMinutes = 120
): SchedulePlan {
  if (bookings.length === 0) return { scheduledStart: null, scheduledEnd: null, leadUserId: current.leadUserId };
  const sorted = [...bookings].sort(byDateThenCreated);
  const firstDate = sorted[0].date;
  const lastDate = sorted[sorted.length - 1].date;
  const onFirst = sorted.filter((b) => b.date === firstDate);
  const onLast = sorted.filter((b) => b.date === lastDate);

  const startTimes = onFirst.map((b) => b.startTime).filter(isHhMm).sort();
  const currentStart = current.scheduledStart ? dateToUkWallTime(current.scheduledStart).time : null;
  const startTime = startTimes[0] ?? currentStart ?? DEFAULT_START_TIME;

  const endTimes = onLast.map((b) => b.endTime).filter(isHhMm).sort();
  const currentEnd = current.scheduledEnd ? dateToUkWallTime(current.scheduledEnd).time : null;
  let endTime = endTimes[endTimes.length - 1] ?? currentEnd ?? addMinutesToHhMm(startTime, defaultDurationMinutes);
  if (firstDate === lastDate && endTime <= startTime) endTime = addMinutesToHhMm(startTime, defaultDurationMinutes);

  const named = sorted.filter((b) => b.userId).map((b) => b.userId as string);
  const leadUserId = current.leadUserId && named.includes(current.leadUserId) ? current.leadUserId : named[0] ?? null;

  return { scheduledStart: ukWallTimeToDate(firstDate, startTime), scheduledEnd: ukWallTimeToDate(lastDate, endTime), leadUserId };
}

/** "Day k of n" for each booked date of one job. */
export function dayNumbers(bookings: BookingLite[]): Record<IsoDate, { day: number; of: number }> {
  const dates = Array.from(new Set(bookings.map((b) => b.date))).sort();
  return Object.fromEntries(dates.map((d, i) => [d, { day: i + 1, of: dates.length }]));
}

export type ManDayTotals = { named: number; tbc: number; total: number; days: number; operatives: number };

/** Booked man-days: each booking row is one operative-day. */
export function bookedManDays(bookings: BookingLite[]): ManDayTotals {
  const named = bookings.filter((b) => b.userId).length;
  const tbc = bookings.length - named;
  return {
    named,
    tbc,
    total: bookings.length,
    days: new Set(bookings.map((b) => b.date)).size,
    operatives: new Set(bookings.filter((b) => b.userId).map((b) => b.userId)).size,
  };
}

export type WarningContext = {
  /** e.g. (d) => nonWorkingReason(d, pattern, titles[d]) from crew-capacity.ts. */
  nonWorkingReason: (date: IsoDate) => string | null;
  absences: AbsenceSpan[];
  /** Bookings on OTHER jobs (any user) that might clash. */
  otherBookings: Array<{ jobId: string; jobNumber: string; date: IsoDate; userId: string | null }>;
  userNames?: Record<string, string>;
};

/** Plain-English warnings for booking `userId` (or a TBC slot) on `date`. Warn, never block. */
export function bookingWarnings(target: { jobId: string; date: IsoDate; userId: string | null }, ctx: WarningContext): string[] {
  const out: string[] = [];
  const reason = ctx.nonWorkingReason(target.date);
  if (reason) out.push(reason);
  if (target.userId) {
    const name = ctx.userNames?.[target.userId] ?? "This operative";
    const absence = ctx.absences.find((x) => x.userId === target.userId && x.startDate <= target.date && target.date <= x.endDate);
    if (absence) out.push(`${name} is off (${(absence.kind ?? "absent").toLowerCase()})`);
    const clashes = ctx.otherBookings.filter((b) => b.userId === target.userId && b.date === target.date && b.jobId !== target.jobId);
    const numbers = Array.from(new Set(clashes.map((c) => c.jobNumber)));
    if (numbers.length) out.push(`${name} is already booked on ${numbers.join(", ")}`);
  }
  return out;
}

/** New dates when a whole job moves by n working days (each booked date shifts; crew and times stay). `shift` is shiftByWorkingDays bound to the pattern. */
export function planShift(bookings: BookingLite[], n: number, shift: (date: IsoDate, n: number) => IsoDate): Array<{ from: IsoDate; to: IsoDate }> {
  const dates = Array.from(new Set(bookings.map((b) => b.date))).sort();
  return dates.map((d) => ({ from: d, to: shift(d, n) }));
}

/**
 * "Same crew every day": for every date the job is booked, exactly these
 * operatives. TBC slots are dropped once a real crew is chosen; an empty
 * crew keeps one TBC slot per date so no day disappears.
 */
export function planSameCrew(bookings: BookingLite[], userIds: string[]): { add: Array<{ date: IsoDate; userId: string | null }>; removeIds: string[] } {
  const dates = Array.from(new Set(bookings.map((b) => b.date))).sort();
  const crew = Array.from(new Set(userIds));
  const add: Array<{ date: IsoDate; userId: string | null }> = [];
  const removeIds: string[] = [];
  for (const d of dates) {
    const onDay = bookings.filter((b) => b.date === d);
    if (crew.length === 0) {
      const keep = onDay.find((b) => !b.userId) ?? null;
      for (const b of onDay) if (b !== keep && b.id) removeIds.push(b.id);
      if (!keep) add.push({ date: d, userId: null });
      continue;
    }
    for (const b of onDay) if (b.id && (!b.userId || !crew.includes(b.userId))) removeIds.push(b.id);
    for (const u of crew) if (!onDay.some((b) => b.userId === u)) add.push({ date: d, userId: u });
  }
  return { add, removeIds };
}

/** True when this exact operative is already on the job that day (TBC slots never count as duplicates). */
export function isDuplicateBooking(existing: BookingLite[], candidate: { jobId: string; date: IsoDate; userId: string | null }): boolean {
  if (!candidate.userId) return false;
  return existing.some((b) => b.jobId === candidate.jobId && b.date === candidate.date && b.userId === candidate.userId);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
