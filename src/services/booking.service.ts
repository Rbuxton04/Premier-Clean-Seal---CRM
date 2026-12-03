import type { Prisma, Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import {
  addDays, eachDate, isIsoDate, isWorkingDay, nonWorkingReason, shiftByWorkingDays, toIsoDate, workingDaysFrom, type IsoDate,
} from "@/lib/crew-capacity";
import {
  bookedManDays, bookingWarnings, dateToUkWallTime, dayNumbers, isDuplicateBooking, planScheduleFromBookings, planSameCrew,
  planShift, type BookingLite, type ManDayTotals,
} from "@/lib/crew-booking";
import { getCapacity, getCrewSettings, listAbsences, listOperatives, type CrewSettings, type OperativeOption, type AbsenceItem } from "@/services/crew.service";

// Phase 3, section 2 -- JobBooking is the source of truth for who works on
// a job and on which days: one row per operative per day (userId null = a
// "to be confirmed" slot). Job.scheduledStart/scheduledEnd/technicianId are
// kept in step from the bookings by syncJobFromBookings(), called after
// every booking change in this file, so everything that still reads the
// old fields (lists, PDFs, reminders, the map's fallback) keeps working.
// technicianId now means "the lead". Bookings are plans, not records, so
// they are hard-deleted; what actually happened is JobLabour (section 3).

export type JobBookingItem = {
  id: string;
  jobId: string;
  date: IsoDate;
  userId: string | null;
  userName: string | null;
  startTime: string | null;
  endTime: string | null;
  createdAt: Date;
};

export type CrewDay = { date: IsoDate; day: number; of: number; bookings: Array<JobBookingItem & { warnings: string[] }>; dayWarnings: string[] };

export type JobCrewView = {
  jobId: string;
  jobNumber: string;
  leadUserId: string | null;
  days: CrewDay[];
  totals: ManDayTotals;
  operatives: OperativeOption[];
  /** For the "add a run" form: the next working day from today. */
  nextWorkingDay: IsoDate;
};

export type BookingChangeResult = { ok: true; warnings: string[]; skipped: number } | { ok: false; message: string };

type Tx = Prisma.TransactionClient;

const bookingSelect = { id: true, jobId: true, date: true, userId: true, startTime: true, endTime: true, createdAt: true, user: { select: { name: true } } } as const;

function dateOnly(d: IsoDate): Date {
  return new Date(`${d}T00:00:00.000Z`);
}

function toItem(r: { id: string; jobId: string; date: Date; userId: string | null; startTime: string | null; endTime: string | null; createdAt: Date; user: { name: string } | null }): JobBookingItem {
  return { id: r.id, jobId: r.jobId, date: toIsoDate(r.date), userId: r.userId, userName: r.user?.name ?? null, startTime: r.startTime, endTime: r.endTime, createdAt: r.createdAt };
}

/** Prisma where-fragment for "assigned to me": I'm the lead, or I'm booked on any day. Spread into a Job where. */
export function assignedToUserWhere(userId: string): Prisma.JobWhereInput {
  return { OR: [{ technicianId: userId }, { bookings: { some: { userId } } }] };
}

/** True when the user leads the job or is booked on it on any date. */
export async function isUserAssignedToJob(jobId: string, userId: string): Promise<boolean> {
  const n = await db.job.count({ where: { id: jobId, organisationId: ORG_ID, ...assignedToUserWhere(userId) } });
  return n > 0;
}

export async function listBookingsForJob(jobId: string): Promise<JobBookingItem[]> {
  const rows = await db.jobBooking.findMany({ where: { jobId, organisationId: ORG_ID }, select: bookingSelect, orderBy: [{ date: "asc" }, { createdAt: "asc" }] });
  return rows.map(toItem);
}

/** Minutes a single-day job lasts by default: the quote's labour line (hours), else 2 hours. */
async function defaultDurationMinutes(client: Tx | typeof db, jobId: string): Promise<number> {
  const job = await client.job.findUnique({ where: { id: jobId }, select: { quote: { select: { lineItems: { where: { unit: "hours" }, select: { quantity: true }, take: 1 } } } } });
  const hours = job?.quote?.lineItems[0] ? Number(job.quote.lineItems[0].quantity) : 2;
  return Math.max(15, Math.round((Number.isFinite(hours) && hours > 0 ? hours : 2) * 60));
}

/**
 * The one place Job.scheduledStart/scheduledEnd/technicianId are derived
 * from JobBooking. Call after every booking change (inside the same
 * transaction where there is one).
 */
export async function syncJobFromBookings(jobId: string, client: Tx | typeof db = db): Promise<void> {
  const [job, rows, duration] = await Promise.all([
    client.job.findUniqueOrThrow({ where: { id: jobId }, select: { scheduledStart: true, scheduledEnd: true, technicianId: true } }),
    client.jobBooking.findMany({ where: { jobId }, select: { jobId: true, date: true, userId: true, startTime: true, endTime: true, createdAt: true } }),
    defaultDurationMinutes(client, jobId),
  ]);
  const bookings: BookingLite[] = rows.map((r) => ({ ...r, date: toIsoDate(r.date) }));
  const plan = planScheduleFromBookings(bookings, { scheduledStart: job.scheduledStart, scheduledEnd: job.scheduledEnd, leadUserId: job.technicianId }, duration);
  const same =
    (plan.scheduledStart?.getTime() ?? null) === (job.scheduledStart?.getTime() ?? null) &&
    (plan.scheduledEnd?.getTime() ?? null) === (job.scheduledEnd?.getTime() ?? null) &&
    plan.leadUserId === job.technicianId;
  if (same) return;
  await client.job.update({ where: { id: jobId }, data: { scheduledStart: plan.scheduledStart, scheduledEnd: plan.scheduledEnd, technicianId: plan.leadUserId } });
}

/** Everything bookingWarnings() needs for a set of dates. */
async function warningContext(dates: IsoDate[], excludeJobId: string, settings?: CrewSettings): Promise<{ settings: CrewSettings; absences: AbsenceItem[]; other: Array<{ jobId: string; jobNumber: string; date: IsoDate; userId: string | null }>; names: Record<string, string> }> {
  const s = settings ?? (await getCrewSettings());
  if (dates.length === 0) return { settings: s, absences: [], other: [], names: {} };
  const sorted = [...dates].sort();
  const [absences, other, users] = await Promise.all([
    listAbsences(sorted[0], sorted[sorted.length - 1]),
    db.jobBooking.findMany({
      where: { organisationId: ORG_ID, date: { in: sorted.map(dateOnly) }, jobId: { not: excludeJobId }, userId: { not: null }, job: { deletedAt: null, status: { not: "CANCELLED" } } },
      select: { jobId: true, date: true, userId: true, job: { select: { jobNumber: true } } },
    }),
    db.user.findMany({ where: { organisationId: ORG_ID }, select: { id: true, name: true } }),
  ]);
  return {
    settings: s,
    absences,
    other: other.map((o) => ({ jobId: o.jobId, jobNumber: o.job.jobNumber, date: toIsoDate(o.date), userId: o.userId })),
    names: Object.fromEntries(users.map((u) => [u.id, u.name])),
  };
}

function warningsFor(targets: Array<{ jobId: string; date: IsoDate; userId: string | null }>, ctx: Awaited<ReturnType<typeof warningContext>>): string[] {
  const out: string[] = [];
  for (const t of targets) {
    const ws = bookingWarnings(t, {
      nonWorkingReason: (d) => nonWorkingReason(d, ctx.settings, ctx.settings.bankHolidayTitles[d]),
      absences: ctx.absences,
      otherBookings: ctx.other,
      userNames: ctx.names,
    });
    for (const w of ws) out.push(`${formatDay(t.date)}: ${w}`);
  }
  return Array.from(new Set(out));
}

export function formatDay(d: IsoDate): string {
  return new Date(`${d}T12:00:00.000Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export async function getJobCrewView(jobId: string): Promise<JobCrewView | null> {
  const job = await db.job.findFirst({ where: { id: jobId, organisationId: ORG_ID }, select: { id: true, jobNumber: true, technicianId: true } });
  if (!job) return null;
  const [bookings, operatives, settings] = await Promise.all([listBookingsForJob(jobId), listOperatives(), getCrewSettings()]);
  const dates = Array.from(new Set(bookings.map((b) => b.date))).sort();
  const ctx = await warningContext(dates, jobId, settings);
  const numbers = dayNumbers(bookings);
  const days: CrewDay[] = dates.map((d) => {
    const dayWarnings: string[] = [];
    const reason = nonWorkingReason(d, settings, settings.bankHolidayTitles[d]);
    if (reason) dayWarnings.push(reason);
    return {
      date: d,
      ...numbers[d],
      dayWarnings,
      bookings: bookings
        .filter((b) => b.date === d)
        .map((b) => ({
          ...b,
          // Day-level reasons (weekend / bank holiday) are shown once on the day, not per chip.
          warnings: bookingWarnings({ jobId, date: d, userId: b.userId }, {
            nonWorkingReason: () => null, absences: ctx.absences, otherBookings: ctx.other, userNames: ctx.names,
          }),
        })),
    };
  });
  const today = toIsoDate(new Date());
  return {
    jobId: job.id,
    jobNumber: job.jobNumber,
    leadUserId: job.technicianId,
    days,
    totals: bookedManDays(bookings),
    operatives,
    nextWorkingDay: workingDaysFrom(today, 1, settings)[0] ?? today,
  };
}

async function jobExists(jobId: string): Promise<boolean> {
  return (await db.job.count({ where: { id: jobId, organisationId: ORG_ID, deletedAt: null } })) > 0;
}

/**
 * Adds bookings to a job, skipping any exact duplicate (same operative,
 * same job, same date -- the service-level uniqueness rule). Returns the
 * warnings for what was added; never blocks on a warning.
 */
export async function addBookings(jobId: string, items: Array<{ date: IsoDate; userId: string | null; startTime?: string | null; endTime?: string | null }>): Promise<BookingChangeResult> {
  if (!(await jobExists(jobId))) return { ok: false, message: "Job not found." };
  if (items.some((i) => !isIsoDate(i.date))) return { ok: false, message: "Invalid date." };
  const existing = await listBookingsForJob(jobId);
  const pending: BookingLite[] = existing.map((b) => ({ jobId, date: b.date, userId: b.userId }));
  const toCreate: typeof items = [];
  let skipped = 0;
  for (const it of items) {
    const cand = { jobId, date: it.date, userId: it.userId };
    if (isDuplicateBooking(pending, cand)) { skipped++; continue; }
    pending.push(cand);
    toCreate.push(it);
  }
  if (toCreate.length) {
    await db.$transaction(async (tx) => {
      await tx.jobBooking.createMany({
        data: toCreate.map((i) => ({ organisationId: ORG_ID, jobId, date: dateOnly(i.date), userId: i.userId, startTime: i.startTime ?? null, endTime: i.endTime ?? null })),
      });
      await syncJobFromBookings(jobId, tx);
    });
  }
  const ctx = await warningContext(toCreate.map((i) => i.date), jobId);
  return { ok: true, warnings: warningsFor(toCreate.map((i) => ({ jobId, date: i.date, userId: i.userId })), ctx), skipped };
}

/** "3 working days from Mon 8 Dec" for these operatives (none = TBC slots). */
export async function addRun(jobId: string, start: IsoDate, count: number, userIds: string[]): Promise<BookingChangeResult> {
  if (!isIsoDate(start) || count < 1 || count > 60) return { ok: false, message: "Choose a start date and between 1 and 60 days." };
  const settings = await getCrewSettings();
  // Starting on a non-working day still books that day (warned), then carries on over working days.
  const dates = isWorkingDay(start, settings) ? workingDaysFrom(start, count, settings) : [start, ...workingDaysFrom(addDays(start, 1), count - 1, settings)];
  const crew = userIds.length ? Array.from(new Set(userIds)) : [null];
  return addBookings(jobId, dates.flatMap((d) => crew.map((u) => ({ date: d, userId: u }))));
}

async function getBooking(id: string): Promise<JobBookingItem | null> {
  const r = await db.jobBooking.findFirst({ where: { id, organisationId: ORG_ID }, select: bookingSelect });
  return r ? toItem(r) : null;
}

export async function removeBooking(id: string): Promise<{ jobId: string } | null> {
  const b = await getBooking(id);
  if (!b) return null;
  await db.$transaction(async (tx) => {
    await tx.jobBooking.delete({ where: { id } });
    await syncJobFromBookings(b.jobId, tx);
  });
  return { jobId: b.jobId };
}

/** Move one operative-day to another date and/or operative (null = TBC). */
export async function moveBooking(id: string, date: IsoDate, userId: string | null): Promise<BookingChangeResult & { jobId?: string }> {
  const b = await getBooking(id);
  if (!b) return { ok: false, message: "Booking not found." };
  if (!isIsoDate(date)) return { ok: false, message: "Invalid date." };
  if (b.date === date && b.userId === userId) return { ok: true, warnings: [], skipped: 0, jobId: b.jobId };
  const others = (await listBookingsForJob(b.jobId)).filter((x) => x.id !== id);
  if (isDuplicateBooking(others.map((x) => ({ jobId: x.jobId, date: x.date, userId: x.userId })), { jobId: b.jobId, date, userId })) {
    return { ok: false, message: "That operative is already on this job that day." };
  }
  await db.$transaction(async (tx) => {
    await tx.jobBooking.update({ where: { id }, data: { date: dateOnly(date), userId } });
    await syncJobFromBookings(b.jobId, tx);
  });
  const ctx = await warningContext([date], b.jobId);
  return { ok: true, warnings: warningsFor([{ jobId: b.jobId, date, userId }], ctx), skipped: 0, jobId: b.jobId };
}

/** Copy one operative-day to another date and/or operative. */
export async function copyBooking(id: string, date: IsoDate, userId: string | null): Promise<BookingChangeResult & { jobId?: string }> {
  const b = await getBooking(id);
  if (!b) return { ok: false, message: "Booking not found." };
  const res = await addBookings(b.jobId, [{ date, userId, startTime: b.startTime, endTime: b.endTime }]);
  if (res.ok && res.skipped) return { ok: false, message: "That operative is already on this job that day." };
  return { ...res, jobId: b.jobId };
}

/** Move the whole job by n working days (negative = earlier); crew and times stay with each day. */
export async function shiftJob(jobId: string, n: number): Promise<BookingChangeResult> {
  if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 260) return { ok: false, message: "Choose a whole number of working days." };
  const [bookings, settings] = await Promise.all([listBookingsForJob(jobId), getCrewSettings()]);
  if (bookings.length === 0) return { ok: false, message: "This job has no booked days to move." };
  const map = new Map(planShift(bookings, n, (d, k) => shiftByWorkingDays(d, k, settings)).map((m) => [m.from, m.to]));
  // Two old days can land on the same new day (e.g. a Sat and a Sun both
  // moving +1). Keep one row per operative per day; drop the extra.
  const seen = new Set<string>();
  const updates: Array<{ id: string; date: IsoDate }> = [];
  const deletes: string[] = [];
  for (const b of bookings) {
    const to = map.get(b.date) ?? b.date;
    const key = `${to}:${b.userId ?? `tbc:${b.id}`}`;
    if (seen.has(key)) { deletes.push(b.id); continue; }
    seen.add(key);
    updates.push({ id: b.id, date: to });
  }
  await db.$transaction(async (tx) => {
    if (deletes.length) await tx.jobBooking.deleteMany({ where: { id: { in: deletes } } });
    for (const u of updates) await tx.jobBooking.update({ where: { id: u.id }, data: { date: dateOnly(u.date) } });
    await syncJobFromBookings(jobId, tx);
  });
  const ctx = await warningContext(updates.map((u) => u.date), jobId, settings);
  const moved = updates.map((u) => ({ jobId, date: u.date, userId: bookings.find((b) => b.id === u.id)?.userId ?? null }));
  return { ok: true, warnings: warningsFor(moved, ctx), skipped: deletes.length };
}

/** "Same crew every day": every booked date gets exactly these operatives. */
export async function setSameCrew(jobId: string, userIds: string[]): Promise<BookingChangeResult> {
  const bookings = await listBookingsForJob(jobId);
  if (bookings.length === 0) return { ok: false, message: "Add at least one day first." };
  const plan = planSameCrew(bookings.map((b) => ({ id: b.id, jobId, date: b.date, userId: b.userId })), userIds);
  const firstTimes = new Map(bookings.map((b) => [b.date, { startTime: b.startTime, endTime: b.endTime }]));
  await db.$transaction(async (tx) => {
    if (plan.removeIds.length) await tx.jobBooking.deleteMany({ where: { id: { in: plan.removeIds } } });
    if (plan.add.length) {
      await tx.jobBooking.createMany({
        data: plan.add.map((a) => ({ organisationId: ORG_ID, jobId, date: dateOnly(a.date), userId: a.userId, startTime: firstTimes.get(a.date)?.startTime ?? null, endTime: firstTimes.get(a.date)?.endTime ?? null })),
      });
    }
    await syncJobFromBookings(jobId, tx);
  });
  const ctx = await warningContext(plan.add.map((a) => a.date), jobId);
  return { ok: true, warnings: warningsFor(plan.add.map((a) => ({ jobId, date: a.date, userId: a.userId })), ctx), skipped: 0 };
}

/** Start/finish times for every booking on one day of a job. */
export async function setDayTimes(jobId: string, date: IsoDate, startTime: string | null, endTime: string | null): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.jobBooking.updateMany({ where: { jobId, organisationId: ORG_ID, date: dateOnly(date) }, data: { startTime, endTime } });
    await syncJobFromBookings(jobId, tx);
  });
}

/** The lead must be one of the job's booked operatives. */
export async function setLead(jobId: string, userId: string): Promise<BookingChangeResult> {
  const booked = await db.jobBooking.count({ where: { jobId, organisationId: ORG_ID, userId } });
  if (!booked) return { ok: false, message: "Book this operative on the job before making them the lead." };
  await db.job.update({ where: { id: jobId }, data: { technicianId: userId } });
  return { ok: true, warnings: [], skipped: 0 };
}

/** Back to the unscheduled tray: every booking goes, the lead is kept. */
export async function unscheduleJob(jobId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.jobBooking.deleteMany({ where: { jobId, organisationId: ORG_ID } });
    await syncJobFromBookings(jobId, tx);
  });
}

/**
 * For a job that has a legacy schedule but no bookings (created before
 * Phase 3 by a path that didn't book, or restored from the bin): one
 * booking per working day from start to end for the lead (else TBC), the
 * same rule the backfill migration used.
 */
export async function ensureBookingsFromLegacySchedule(jobId: string, client: Tx | typeof db = db): Promise<number> {
  const job = await client.job.findUnique({ where: { id: jobId }, select: { scheduledStart: true, scheduledEnd: true, technicianId: true, _count: { select: { bookings: true } } } });
  if (!job || !job.scheduledStart || job._count.bookings > 0) return 0;
  const settings = await getCrewSettings();
  const start = dateToUkWallTime(job.scheduledStart);
  const end = job.scheduledEnd && job.scheduledEnd > job.scheduledStart ? dateToUkWallTime(job.scheduledEnd) : null;
  const lastDate = end && end.date >= start.date ? end.date : start.date;
  const capped = eachDate(start.date, lastDate).slice(0, 61);
  const dates = capped.filter((d, i) => i === 0 || isWorkingDay(d, settings));
  await client.jobBooking.createMany({
    data: dates.map((d) => ({ organisationId: ORG_ID, jobId, date: dateOnly(d), userId: job.technicianId, startTime: start.time, endTime: end ? end.time : null })),
  });
  return dates.length;
}

// ---------------------------------------------------------------- calendar

export type CalendarBookingItem = {
  id: string;
  jobId: string;
  date: IsoDate;
  userId: string | null;
  startTime: string | null;
  endTime: string | null;
  day: number;
  of: number;
  /** Everyone named on this job that day, for the crew initials. */
  crew: Array<{ id: string; name: string }>;
  job: {
    id: string;
    jobNumber: string;
    status: string;
    sector: Sector;
    isExternal: boolean | null;
    technicianId: string | null;
    customer: { id: string; name: string };
    property: { id: string; postcode: string; latitude: number | null; longitude: number | null } | null;
  };
};

/** Bookings dated in [start, end] (inclusive) for live jobs, with "Day k of n" and the day's crew. */
export async function listCalendarBookings(start: IsoDate, end: IsoDate, sector?: Sector): Promise<CalendarBookingItem[]> {
  const jobFilter: Prisma.JobWhereInput = { deletedAt: null, customer: { deletedAt: null }, ...(sector ? { sector } : {}) };
  const rows = await db.jobBooking.findMany({
    where: { organisationId: ORG_ID, date: { gte: dateOnly(start), lte: dateOnly(end) }, job: jobFilter },
    select: {
      ...bookingSelect,
      job: {
        select: {
          id: true, jobNumber: true, status: true, sector: true, isExternal: true, technicianId: true,
          customer: { select: { id: true, name: true } },
          property: { select: { id: true, postcode: true, latitude: true, longitude: true } },
        },
      },
    },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  const jobIds = Array.from(new Set(rows.map((r) => r.jobId)));
  // Day numbering needs every booked date of each job, not just this week's.
  const allDates = jobIds.length
    ? await db.jobBooking.findMany({ where: { jobId: { in: jobIds } }, select: { jobId: true, date: true, userId: true } })
    : [];
  const numbersByJob = new Map<string, Record<IsoDate, { day: number; of: number }>>();
  for (const id of jobIds) numbersByJob.set(id, dayNumbers(allDates.filter((d) => d.jobId === id).map((d) => ({ jobId: id, date: toIsoDate(d.date), userId: d.userId }))));
  return rows.map((r) => {
    const date = toIsoDate(r.date);
    const n = numbersByJob.get(r.jobId)?.[date] ?? { day: 1, of: 1 };
    const crew = rows
      .filter((x) => x.jobId === r.jobId && toIsoDate(x.date) === date && x.userId && x.user)
      .map((x) => ({ id: x.userId as string, name: x.user!.name }));
    return {
      id: r.id, jobId: r.jobId, date, userId: r.userId, startTime: r.startTime, endTime: r.endTime,
      day: n.day, of: n.of, crew, job: r.job,
    };
  });
}

/** Map/route: the job ids with a booking on this date, for one operative or anyone. */
export async function jobIdsBookedOn(date: IsoDate, userId?: string): Promise<string[]> {
  const rows = await db.jobBooking.findMany({
    where: { organisationId: ORG_ID, date: dateOnly(date), ...(userId ? { userId } : {}) },
    select: { jobId: true },
    distinct: ["jobId"],
  });
  return rows.map((r) => r.jobId);
}

export type CalendarUnscheduledJob = CalendarBookingItem["job"] & { price: unknown };

export type CalendarWeek = {
  operatives: OperativeOption[];
  bookings: CalendarBookingItem[];
  unscheduled: CalendarUnscheduledJob[];
  absences: AbsenceItem[];
  /** date -> "Saturday" / "Bank holiday: Christmas Day" for shading. */
  nonWorking: Record<IsoDate, string>;
  /** Per operative for the whole Mon-Sun week: named bookings vs available operative-days. */
  rowCounts: Record<string, { booked: number; available: number }>;
  tbcCount: number;
};

/** Everything the calendar needs for one week (weekStart = Monday). */
export async function getCalendarWeek(weekStart: IsoDate, sector?: Sector): Promise<CalendarWeek> {
  const weekEnd = addDays(weekStart, 6);
  const [bookings, capacity, unscheduledRows] = await Promise.all([
    listCalendarBookings(weekStart, weekEnd, sector),
    getCapacity(weekStart, weekEnd),
    db.job.findMany({
      where: {
        organisationId: ORG_ID, deletedAt: null, customer: { deletedAt: null }, bookings: { none: {} },
        status: { notIn: ["COMPLETED", "CANCELLED"] }, ...(sector ? { sector } : {}),
      },
      select: {
        id: true, jobNumber: true, status: true, sector: true, isExternal: true, technicianId: true, price: true,
        customer: { select: { id: true, name: true } },
        property: { select: { id: true, postcode: true, latitude: true, longitude: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const { settings, absences, operatives, result } = capacity;
  const nonWorking: Record<IsoDate, string> = {};
  for (const d of eachDate(weekStart, weekEnd)) {
    const r = nonWorkingReason(d, settings, settings.bankHolidayTitles[d]);
    if (r) nonWorking[d] = r;
  }
  const rowCounts: CalendarWeek["rowCounts"] = {};
  for (const o of operatives) rowCounts[o.id] = { booked: bookings.filter((b) => b.userId === o.id).length, available: result.byUser[o.id] ?? 0 };
  return { operatives, bookings, unscheduled: unscheduledRows, absences, nonWorking, rowCounts, tbcCount: bookings.filter((b) => !b.userId).length };
}
