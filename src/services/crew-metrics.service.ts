import type { Prisma, Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { addDays, toIsoDate, type IsoDate } from "@/lib/crew-capacity";
import { dateToUkWallTime, ukWallTimeToDate } from "@/lib/crew-booking";
import {
  monthRange, mondayOf, perOperative, poundsPerManDay, priceExVat, productivity, utilisationPct, weekStrip,
  type MetricJob, type MoneyBucket, type OperativeRow, type WeekLoad,
} from "@/lib/crew-metrics";
import { getCapacity, getCrewSettings } from "@/services/crew.service";

// Phase 3, section 4 -- crew metrics. The maths and the definitions live
// in the pure src/lib/crew-metrics.ts; this file only loads the inputs.
// Every figure respects the sector switch EXCEPT the Domestic/Commercial
// £ per man-day split, which always shows both. Available capacity is
// company-wide (operatives aren't split by sector).
//
// SEAM: labour cost per man-day -- see the note in src/lib/crew-metrics.ts.

export type CrewPeriodMetrics = {
  label: string;
  start: IsoDate;
  end: IsoDate;
  manDaysWorked: number;
  available: number;
  utilisation: number | null;
  /** all = respects the sector switch; DOMESTIC/COMMERCIAL = always both. */
  money: { all: MoneyBucket; DOMESTIC: MoneyBucket; COMMERCIAL: MoneyBucket; excluded: number };
  productivity: { metresPerManDay: number | null; bathroomsPerManDay: number | null; jobsWithMetres: number; jobsWithBathrooms: number };
};

export type CrewMetrics = {
  thisMonth: CrewPeriodMetrics;
  lastMonth: CrewPeriodMetrics;
  strip: Array<WeekLoad & { pct: number | null }>;
  workingDayHours: number;
  planMetresPerManDay: number | null;
  planBathroomsPerManDay: number | null;
};

function dateOnly(d: IsoDate): Date {
  return new Date(`${d}T00:00:00.000Z`);
}

/** UK-day bounds of [start, end] as instants, for DateTime columns like actualEnd. */
function instantRange(start: IsoDate, end: IsoDate): { gte: Date; lt: Date } {
  return { gte: ukWallTimeToDate(start, "00:00"), lt: ukWallTimeToDate(addDays(end, 1), "00:00") };
}

/** Completed jobs (by actualEnd in the period) as metric inputs, across every sector. */
async function completedJobs(start: IsoDate, end: IsoDate): Promise<Array<MetricJob & { sector: Sector }>> {
  const rows = await db.job.findMany({
    where: { organisationId: ORG_ID, deletedAt: null, status: "COMPLETED", actualEnd: instantRange(start, end) },
    select: {
      id: true, sector: true, price: true, metresInstalled: true,
      quote: { select: { total: true, subtotal: true } },
      labour: { where: { deletedAt: null, hours: { gt: 0 } }, select: { hours: true } },
      _count: { select: { roomVisits: true } },
    },
    orderBy: { actualEnd: "asc" },
  });
  return rows.map((j) => ({
    jobId: j.id,
    sector: j.sector,
    priceExVat: priceExVat(Number(j.price), j.quote ? Number(j.quote.total) : null, j.quote ? Number(j.quote.subtotal) : null),
    hours: j.labour.reduce((s, l) => s + Number(l.hours), 0),
    metres: j.metresInstalled != null ? Number(j.metresInstalled) : null,
    bathrooms: j._count.roomVisits,
  }));
}

/** Hours of labour dated in the period (any job status), by user. */
async function hoursByUser(start: IsoDate, end: IsoDate, sector?: Sector): Promise<Record<string, number>> {
  const rows = await db.jobLabour.groupBy({
    by: ["userId"],
    where: { organisationId: ORG_ID, deletedAt: null, hours: { gt: 0 }, date: { gte: dateOnly(start), lte: dateOnly(end) }, job: { deletedAt: null, ...(sector ? { sector } : {}) } },
    _sum: { hours: true },
  });
  return Object.fromEntries(rows.map((r) => [r.userId, Number(r._sum.hours ?? 0)]));
}

export async function getCrewPeriodMetrics(label: string, start: IsoDate, end: IsoDate, sector?: Sector): Promise<CrewPeriodMetrics> {
  const [settings, jobs, hours, capacity] = await Promise.all([getCrewSettings(), completedJobs(start, end), hoursByUser(start, end, sector), getCapacity(start, end)]);
  const dh = settings.workingDayHours;
  const filtered = sector ? jobs.filter((j) => j.sector === sector) : jobs;
  const split = poundsPerManDay(jobs, dh);
  const own = poundsPerManDay(filtered, dh);
  const workedHours = Object.values(hours).reduce((s, h) => s + h, 0);
  const manDaysWorked = Math.round((workedHours / dh) * 100) / 100;
  return {
    label, start, end,
    manDaysWorked,
    available: capacity.result.total,
    utilisation: utilisationPct(workedHours / dh, capacity.result.total),
    money: { all: own.all, DOMESTIC: split.DOMESTIC, COMMERCIAL: split.COMMERCIAL, excluded: own.excluded },
    productivity: productivity(filtered, dh),
  };
}

/** Booked utilisation for the 4 weeks from this Monday; TBC slots counted separately. */
export async function getBookedStrip(sector?: Sector, weeks = 4): Promise<Array<WeekLoad & { pct: number | null }>> {
  const firstMonday = mondayOf(dateToUkWallTime(new Date()).date);
  const loads: WeekLoad[] = [];
  for (let i = 0; i < weeks; i++) {
    const ws = addDays(firstMonday, i * 7);
    const we = addDays(ws, 6);
    const jobWhere: Prisma.JobWhereInput = { deletedAt: null, customer: { deletedAt: null }, status: { not: "CANCELLED" }, ...(sector ? { sector } : {}) };
    const [cap, booked, tbc] = await Promise.all([
      getCapacity(ws, we),
      db.jobBooking.count({ where: { organisationId: ORG_ID, date: { gte: dateOnly(ws), lte: dateOnly(we) }, userId: { not: null }, user: { active: true, isOperative: true }, job: jobWhere } }),
      db.jobBooking.count({ where: { organisationId: ORG_ID, date: { gte: dateOnly(ws), lte: dateOnly(we) }, userId: null, job: jobWhere } }),
    ]);
    loads.push({ weekStart: ws, available: cap.result.total, booked, tbc });
  }
  return weekStrip(loads);
}

export async function getCrewMetrics(sector?: Sector): Promise<CrewMetrics> {
  const today = dateToUkWallTime(new Date()).date;
  const tm = monthRange(today, 0);
  const lm = monthRange(today, -1);
  const [settings, thisMonth, lastMonth, strip] = await Promise.all([
    getCrewSettings(),
    getCrewPeriodMetrics("This month", tm.start, tm.end, sector),
    getCrewPeriodMetrics("Last month", lm.start, lm.end, sector),
    getBookedStrip(sector),
  ]);
  return { thisMonth, lastMonth, strip, workingDayHours: settings.workingDayHours, planMetresPerManDay: settings.planMetresPerManDay, planBathroomsPerManDay: settings.planBathroomsPerManDay };
}

/**
 * Per-operative figures for a period -- ADMIN ONLY (callers check). Revenue
 * is shared by hours across the people who worked each completed job.
 */
export async function getOperativeTable(start: IsoDate, end: IsoDate, sector?: Sector): Promise<OperativeRow[]> {
  const [settings, jobs, hours, capacity] = await Promise.all([getCrewSettings(), completedJobs(start, end), hoursByUser(start, end, sector), getCapacity(start, end)]);
  const filtered = sector ? jobs.filter((j) => j.sector === sector) : jobs;
  const revenue = Object.fromEntries(filtered.filter((j) => j.hours > 0).map((j) => [j.jobId, j.priceExVat]));
  const labour = await db.jobLabour.findMany({
    where: { organisationId: ORG_ID, deletedAt: null, hours: { gt: 0 }, jobId: { in: Object.keys(revenue) } },
    select: { userId: true, jobId: true, hours: true },
  });
  // Everyone currently on the tools, plus anyone who logged labour in the period.
  const extraIds = Object.keys(hours).filter((id) => !capacity.operatives.some((o) => o.id === id));
  const extra = extraIds.length ? await db.user.findMany({ where: { id: { in: extraIds } }, select: { id: true, name: true } }) : [];
  const ops = [
    ...capacity.operatives.map((o) => ({ userId: o.id, name: o.name, available: capacity.result.byUser[o.id] ?? 0 })),
    ...extra.map((u) => ({ userId: u.id, name: u.name, available: 0 })),
  ];
  return perOperative(ops, labour.map((l) => ({ userId: l.userId, jobId: l.jobId, hours: Number(l.hours) })), revenue, settings.workingDayHours, hours);
}

/** The weekly insight report's crew line (last 7 days). */
export async function getCrewWeekStats(periodStart: Date, periodEnd: Date): Promise<CrewPeriodMetrics> {
  return getCrewPeriodMetrics("Last 7 days", toIsoDate(periodStart), toIsoDate(periodEnd));
}
