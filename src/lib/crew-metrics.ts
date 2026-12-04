// Phase 3, section 4 -- crew metrics maths, pure (no DB, no Next) so the
// dashboard card, Insights, the weekly report and
// scripts/check-crew-metrics.mjs agree. Import-free.
//
// Definitions (also shown in the UI):
// - £ per man-day: job price ex VAT / man-days worked, for COMPLETED jobs
//   (by actualEnd) that have labour recorded. Jobs with no labour are
//   excluded and counted, never guessed.
// - Worked utilisation: man-days worked (JobLabour dated in the period) /
//   available operative-days (working days x active operatives, minus
//   days off and bank holidays).
// - Booked utilisation: named booked operative-days / available, per
//   week; TBC slots are shown separately and not counted as booked.
//
// SEAM: labour cost per man-day. There is deliberately no cost field yet;
// when one exists, margin per man-day = poundsPerManDay - costPerManDay.

type IsoDate = string;
export type SectorKey = "DOMESTIC" | "COMMERCIAL";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * A job price is VAT-inclusive like the quote total it came from. Ex VAT
 * uses the quote's own total/subtotal ratio (a no-op while VAT isn't
 * applied); with no quote the price is taken as already ex VAT.
 */
export function priceExVat(price: number, quoteTotal?: number | null, quoteSubtotal?: number | null): number {
  if (!Number.isFinite(price)) return 0;
  if (quoteTotal && quoteSubtotal && quoteTotal > 0 && quoteSubtotal > 0 && quoteTotal >= quoteSubtotal) {
    return round2(price * (quoteSubtotal / quoteTotal));
  }
  return round2(price);
}

export type MetricJob = {
  jobId: string;
  sector: SectorKey;
  priceExVat: number;
  /** Hours of recorded labour (0 = labour not recorded). */
  hours: number;
  metres: number | null;
  bathrooms: number;
};

export type MoneyBucket = { revenue: number; manDays: number; jobs: number; perManDay: number | null };

function bucket(jobs: MetricJob[], dayHours: number): MoneyBucket {
  const revenue = round2(jobs.reduce((s, j) => s + j.priceExVat, 0));
  const exact = jobs.reduce((s, j) => s + j.hours, 0) / dayHours;
  return { revenue, manDays: round2(exact), jobs: jobs.length, perManDay: exact > 0 ? round2(revenue / exact) : null };
}

function dayHoursOf(h: number): number {
  return Number.isFinite(h) && h > 0 ? h : 8;
}

/** £ per man-day overall and per sector, plus how many completed jobs were left out for having no labour. */
export function poundsPerManDay(jobs: MetricJob[], workingDayHours: number): { all: MoneyBucket; DOMESTIC: MoneyBucket; COMMERCIAL: MoneyBucket; excluded: number } {
  const dh = dayHoursOf(workingDayHours);
  const withLabour = jobs.filter((j) => j.hours > 0);
  return {
    all: bucket(withLabour, dh),
    DOMESTIC: bucket(withLabour.filter((j) => j.sector === "DOMESTIC"), dh),
    COMMERCIAL: bucket(withLabour.filter((j) => j.sector === "COMMERCIAL"), dh),
    excluded: jobs.length - withLabour.length,
  };
}

/** Metres and bathrooms per man-day over jobs with labour; each rate only uses jobs that recorded that output. */
export function productivity(jobs: MetricJob[], workingDayHours: number): { metresPerManDay: number | null; bathroomsPerManDay: number | null; jobsWithMetres: number; jobsWithBathrooms: number } {
  const dh = dayHoursOf(workingDayHours);
  const withLabour = jobs.filter((j) => j.hours > 0);
  const m = withLabour.filter((j) => j.metres != null && j.metres > 0);
  const b = withLabour.filter((j) => j.bathrooms > 0);
  const rate = (list: MetricJob[], value: (j: MetricJob) => number) => {
    const md = list.reduce((s, j) => s + j.hours, 0) / dh;
    return md > 0 ? round2(list.reduce((s, j) => s + value(j), 0) / md) : null;
  };
  return { metresPerManDay: rate(m, (j) => j.metres ?? 0), bathroomsPerManDay: rate(b, (j) => j.bathrooms), jobsWithMetres: m.length, jobsWithBathrooms: b.length };
}

/** Percentage to 1 dp, or null when nothing was available. */
export function utilisationPct(used: number, available: number): number | null {
  if (!Number.isFinite(available) || available <= 0) return null;
  return Math.round((used / available) * 1000) / 10;
}

export type WeekLoad = { weekStart: IsoDate; available: number; booked: number; tbc: number };

/** The 4-week booked-utilisation strip. */
export function weekStrip(weeks: WeekLoad[]): Array<WeekLoad & { pct: number | null }> {
  return weeks.map((w) => ({ ...w, pct: utilisationPct(w.booked, w.available) }));
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** First and last date of the month `offset` months from `today` (0 = this month, -1 = last month). */
export function monthRange(today: IsoDate, offset: number): { start: IsoDate; end: IsoDate } {
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + offset, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  return {
    start: `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-01`,
    end: `${last.getUTCFullYear()}-${pad(last.getUTCMonth() + 1)}-${pad(last.getUTCDate())}`,
  };
}

/** Monday of the week containing `d`. */
export function mondayOf(d: IsoDate): IsoDate {
  const t = new Date(`${d}T00:00:00.000Z`);
  const wd = t.getUTCDay() === 0 ? 7 : t.getUTCDay();
  t.setUTCDate(t.getUTCDate() - (wd - 1));
  return t.toISOString().slice(0, 10);
}

export type OperativeRow = { userId: string; name: string; manDaysWorked: number; available: number; utilisation: number | null; jobs: number; revenueShare: number; perManDay: number | null };

/**
 * Per-operative table (Admin only). Revenue is shared between the people
 * who worked a job in proportion to their hours, so the per-operative £ per
 * man-day adds up to the company figure rather than double counting.
 */
export function perOperative(
  operatives: Array<{ userId: string; name: string; available: number }>,
  labour: Array<{ userId: string; jobId: string; hours: number }>,
  jobRevenue: Record<string, number>,
  workingDayHours: number,
  /** Hours by user dated in the period (any job), for worked utilisation. */
  periodHours: Record<string, number>
): OperativeRow[] {
  const dh = dayHoursOf(workingDayHours);
  const jobHours: Record<string, number> = {};
  for (const l of labour) jobHours[l.jobId] = (jobHours[l.jobId] ?? 0) + l.hours;
  return operatives.map((o) => {
    const mine = labour.filter((l) => l.userId === o.userId && jobRevenue[l.jobId] != null);
    const share = mine.reduce((s, l) => s + (jobHours[l.jobId] > 0 ? (jobRevenue[l.jobId] * l.hours) / jobHours[l.jobId] : 0), 0);
    const hoursOnRevenue = mine.reduce((s, l) => s + l.hours, 0);
    const worked = round2((periodHours[o.userId] ?? 0) / dh);
    return {
      userId: o.userId,
      name: o.name,
      manDaysWorked: worked,
      available: o.available,
      utilisation: utilisationPct((periodHours[o.userId] ?? 0) / dh, o.available),
      jobs: new Set(mine.map((l) => l.jobId)).size,
      revenueShare: round2(share),
      perManDay: hoursOnRevenue > 0 ? round2(share / (hoursOnRevenue / dh)) : null,
    };
  });
}
