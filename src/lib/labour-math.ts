// Phase 3, section 3 -- labour recorded on completion (JobLabour), pure (no
// DB, no Next) so the completion step's live totals, the services and
// scripts/check-labour-math.mjs share one set of rules. Import-free.
//
// A man-day is workingDayHours of labour (Settings -> Crew & working days,
// default 8): man-days = hours / workingDayHours. Nothing here ever invents
// labour: figures only come from rows someone recorded.

type IsoDate = string;

export type LabourRowLite = { userId: string; date: IsoDate; hours: number };

export type LabourSourceLite = "PLANNED" | "MY_DAY" | "MANUAL";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Hours as man-days (2 dp). A zero/invalid working day counts as 8 hours. */
export function manDays(hours: number, workingDayHours: number): number {
  const day = Number.isFinite(workingDayHours) && workingDayHours > 0 ? workingDayHours : 8;
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  return round2(hours / day);
}

/** A valid hours value for one person on one day: > 0 and at most 24, to 2 dp. */
export function isValidHours(h: unknown): h is number {
  return typeof h === "number" && Number.isFinite(h) && h > 0 && h <= 24 && round2(h) === h;
}

/** Hours between two instants, to the nearest quarter hour, capped at 24 (My day Start/Finish). */
export function hoursBetween(start: Date, finish: Date): number {
  const ms = finish.getTime() - start.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.min(24, Math.round((ms / 3_600_000) * 4) / 4);
}

export type LabourTotals = {
  hours: number;
  manDays: number;
  operatives: number;
  days: number;
  /** Null when there are no man-days or no metres recorded. */
  metresPerManDay: number | null;
  bathroomsPerManDay: number | null;
};

/** Totals for one job's labour, plus productivity against metres installed and room visits (bathrooms). */
export function labourTotals(rows: LabourRowLite[], workingDayHours: number, output: { metres?: number | null; bathrooms?: number | null } = {}): LabourTotals {
  const hours = round2(rows.reduce((s, r) => s + (Number.isFinite(r.hours) ? r.hours : 0), 0));
  const md = manDays(hours, workingDayHours);
  // Rates divide by the unrounded man-days so 2 dp rounding happens once.
  const exact = hours / (Number.isFinite(workingDayHours) && workingDayHours > 0 ? workingDayHours : 8);
  const per = (n: number | null | undefined) => (exact > 0 && n != null && Number.isFinite(n) && n > 0 ? round2(n / exact) : null);
  return {
    hours,
    manDays: md,
    operatives: new Set(rows.map((r) => r.userId)).size,
    days: new Set(rows.map((r) => r.date)).size,
    metresPerManDay: per(output.metres),
    bathroomsPerManDay: per(output.bathrooms),
  };
}

export type PrefillRow = { userId: string; date: IsoDate; hours: number; source: LabourSourceLite };

/**
 * The completion step's starting rows: one per named booking at a full
 * working day (PLANNED), except where the operative logged that day on My
 * day (their finished hours win, MY_DAY). My day entries with no matching
 * booking are added too. TBC bookings (no operative) are skipped -- there
 * is nobody to credit.
 */
export function prefillLabour(
  bookings: Array<{ userId: string | null; date: IsoDate }>,
  myDay: Array<{ userId: string; date: IsoDate; hours: number }>,
  workingDayHours: number
): PrefillRow[] {
  const day = Number.isFinite(workingDayHours) && workingDayHours > 0 ? workingDayHours : 8;
  const out = new Map<string, PrefillRow>();
  for (const b of bookings) {
    if (!b.userId) continue;
    out.set(`${b.userId}:${b.date}`, { userId: b.userId, date: b.date, hours: day, source: "PLANNED" });
  }
  for (const m of myDay) {
    if (!(m.hours > 0)) continue;
    out.set(`${m.userId}:${m.date}`, { userId: m.userId, date: m.date, hours: round2(m.hours), source: "MY_DAY" });
  }
  return Array.from(out.values()).sort((a, b) => (a.date === b.date ? a.userId.localeCompare(b.userId) : a.date < b.date ? -1 : 1));
}

/** First and last labour dates, for Job.actualStart/actualEnd when the form left them blank. */
export function labourSpan(rows: Array<{ date: IsoDate }>): { first: IsoDate; last: IsoDate } | null {
  if (rows.length === 0) return null;
  const dates = rows.map((r) => r.date).sort();
  return { first: dates[0], last: dates[dates.length - 1] };
}

/** One row per operative per day: true when two rows share both (the completion form refuses this). */
export function hasDuplicateLabour(rows: Array<{ userId: string; date: IsoDate }>): boolean {
  const seen = new Set<string>();
  for (const r of rows) {
    const k = `${r.userId}:${r.date}`;
    if (seen.has(k)) return true;
    seen.add(k);
  }
  return false;
}
