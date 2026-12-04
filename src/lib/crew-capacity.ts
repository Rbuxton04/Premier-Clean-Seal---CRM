// Phase 3, section 1.5 -- the one place "how many operative-days are
// available" is worked out. Pure (no DB, no Next, no imports) so the
// calendar, the crew panel, the metrics service and
// scripts/check-crew-capacity.mjs all share exactly the same rules.
//
// All dates are plain calendar dates as "YYYY-MM-DD" strings (UTC-based
// arithmetic, so no timezone or DST shift can move a day). Ranges are
// inclusive at both ends.

export type IsoDate = string; // "YYYY-MM-DD"

export type WorkingPattern = {
  /** ISO weekdays that are working days: 1 = Monday ... 7 = Sunday. */
  workingWeekdays: number[];
  /** Bank holiday dates (England & Wales). Ignored when countBankHolidays is false. */
  bankHolidays: IsoDate[];
  countBankHolidays: boolean;
};

export type CapacityOperative = {
  userId: string;
  /** First date they can count (e.g. joined mid-range). Null = no lower bound. */
  activeFrom?: IsoDate | null;
  /** Last date they can count (e.g. left). Null = no upper bound. */
  activeTo?: IsoDate | null;
};

export type CapacityAbsence = { userId: string; startDate: IsoDate; endDate: IsoDate };

export type CapacityResult = {
  /** Available operative-days across everyone. */
  total: number;
  byUser: Record<string, number>;
  byDate: Record<IsoDate, number>;
  /** Working dates in the range (after weekdays and bank holidays, before absences). */
  workingDates: IsoDate[];
};

const DAY_MS = 86_400_000;

function toMs(d: IsoDate): number {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day);
}

function fromMs(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isIsoDate(v: unknown): v is IsoDate {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toMs(v)) && fromMs(toMs(v)) === v;
}

/** A Date's calendar date in UTC (how @db.Date values come back from Prisma). */
export function toIsoDate(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: IsoDate, n: number): IsoDate {
  return fromMs(toMs(d) + n * DAY_MS);
}

/** ISO weekday, 1 = Monday ... 7 = Sunday. */
export function isoWeekday(d: IsoDate): number {
  const js = new Date(toMs(d)).getUTCDay(); // 0 = Sunday
  return js === 0 ? 7 : js;
}

export function eachDate(start: IsoDate, end: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  for (let ms = toMs(start); ms <= toMs(end); ms += DAY_MS) out.push(fromMs(ms));
  return out;
}

export function isBankHoliday(d: IsoDate, pattern: WorkingPattern): boolean {
  return pattern.countBankHolidays && pattern.bankHolidays.includes(d);
}

export function isWorkingDay(d: IsoDate, pattern: WorkingPattern): boolean {
  return pattern.workingWeekdays.includes(isoWeekday(d)) && !isBankHoliday(d, pattern);
}

/** Why a date isn't a working day, for warnings -- null when it is one. */
export function nonWorkingReason(d: IsoDate, pattern: WorkingPattern, bankHolidayTitle?: string): string | null {
  if (isBankHoliday(d, pattern)) return bankHolidayTitle ? `Bank holiday (${bankHolidayTitle})` : "Bank holiday";
  if (!pattern.workingWeekdays.includes(isoWeekday(d))) return "Not a working day";
  return null;
}

export function isAbsentOn(userId: string, d: IsoDate, absences: CapacityAbsence[]): boolean {
  return absences.some((a) => a.userId === userId && a.startDate <= d && d <= a.endDate);
}

/** The next `count` working dates starting at `start` (start itself included if it is a working day). */
export function workingDaysFrom(start: IsoDate, count: number, pattern: WorkingPattern): IsoDate[] {
  const out: IsoDate[] = [];
  if (count <= 0 || pattern.workingWeekdays.length === 0) return out;
  let d = start;
  // Hard stop so a pattern with every day a bank holiday can never loop forever.
  for (let guard = 0; out.length < count && guard < 3660; guard++) {
    if (isWorkingDay(d, pattern)) out.push(d);
    d = addDays(d, 1);
  }
  return out;
}

/** Moves a date by n working days (n may be negative). A non-working start date first snaps forward to the next working day. */
export function shiftByWorkingDays(d: IsoDate, n: number, pattern: WorkingPattern): IsoDate {
  if (pattern.workingWeekdays.length === 0) return addDays(d, n);
  let cur = d;
  let guard = 0;
  while (!isWorkingDay(cur, pattern) && guard++ < 3660) cur = addDays(cur, 1);
  const step = n >= 0 ? 1 : -1;
  let remaining = Math.abs(n);
  while (remaining > 0 && guard++ < 7320) {
    cur = addDays(cur, step);
    if (isWorkingDay(cur, pattern)) remaining--;
  }
  return cur;
}

/**
 * Phase 4A -- "+N working days" for follow-ups and quote chasers: steps
 * forward (or back, n < 0) counting only working days, never counting the
 * start date itself. Unlike shiftByWorkingDays the start is NOT snapped
 * first, so Saturday + 1 = Monday and Friday + 3 = Wednesday. n = 0 returns
 * the date unchanged.
 */
export function addWorkingDays(d: IsoDate, n: number, pattern: WorkingPattern): IsoDate {
  if (n === 0) return d;
  if (pattern.workingWeekdays.length === 0) return addDays(d, n);
  const step = n > 0 ? 1 : -1;
  let remaining = Math.abs(n);
  let cur = d;
  for (let guard = 0; remaining > 0 && guard < 7320; guard++) {
    cur = addDays(cur, step);
    if (isWorkingDay(cur, pattern)) remaining--;
  }
  return cur;
}

/** Working days between two dates (signed): how far a whole job moves when its first day moves from `from` to `to`. */
export function workingDaysBetween(from: IsoDate, to: IsoDate, pattern: WorkingPattern): number {
  if (from === to) return 0;
  const forward = to > from;
  const [a, b] = forward ? [from, to] : [to, from];
  const n = eachDate(addDays(a, 1), b).filter((d) => isWorkingDay(d, pattern)).length;
  return forward ? n : -n;
}

/**
 * Available operative-days for a date range: every working date (not a
 * non-working weekday, not a counted bank holiday) on which an operative is
 * active and not absent.
 */
export function availableOperativeDays(
  start: IsoDate,
  end: IsoDate,
  operatives: CapacityOperative[],
  absences: CapacityAbsence[],
  pattern: WorkingPattern
): CapacityResult {
  const workingDates = start <= end ? eachDate(start, end).filter((d) => isWorkingDay(d, pattern)) : [];
  const byUser: Record<string, number> = {};
  const byDate: Record<IsoDate, number> = {};
  let total = 0;
  for (const d of workingDates) byDate[d] = 0;
  for (const op of operatives) {
    let n = 0;
    for (const d of workingDates) {
      if (op.activeFrom && d < op.activeFrom) continue;
      if (op.activeTo && d > op.activeTo) continue;
      if (isAbsentOn(op.userId, d, absences)) continue;
      n++;
      byDate[d]++;
    }
    byUser[op.userId] = (byUser[op.userId] ?? 0) + n;
    total += n;
  }
  return { total, byUser, byDate, workingDates };
}

export type BankHolidayEvent = { date: IsoDate; title: string };

/** Pulls England & Wales events out of GOV.UK's bank-holidays.json. Anything malformed is skipped, never thrown. */
export function parseGovUkBankHolidays(json: unknown, division = "england-and-wales"): BankHolidayEvent[] {
  if (!json || typeof json !== "object") return [];
  const div = (json as Record<string, unknown>)[division];
  if (!div || typeof div !== "object") return [];
  const events = (div as Record<string, unknown>).events;
  if (!Array.isArray(events)) return [];
  const out: BankHolidayEvent[] = [];
  for (const e of events) {
    if (!e || typeof e !== "object") continue;
    const date = (e as Record<string, unknown>).date;
    const title = (e as Record<string, unknown>).title;
    if (isIsoDate(date)) out.push({ date, title: typeof title === "string" ? title : "Bank holiday" });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
