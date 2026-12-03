import { db } from "@/lib/db";
import { parseGovUkBankHolidays, type BankHolidayEvent } from "@/lib/crew-capacity";

// Phase 3, section 1.3 -- England & Wales bank holidays from GOV.UK's
// official feed, cached in BankHolidayCache. Refreshed lazily: the first
// read after the cache is a month old triggers one fetch (4s cap). A failed
// fetch is recorded and retried at most hourly; until a fetch has ever
// succeeded the app simply knows of no bank holidays (Settings says so).
// Nothing here ever throws to a caller -- a bank holiday lookup must never
// break a page.

const SOURCE_URL = "https://www.gov.uk/bank-holidays.json";
const DIVISION = "england-and-wales";
const REFRESH_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const RETRY_FAILED_AFTER_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4000;

export type BankHolidayStatus = {
  events: BankHolidayEvent[];
  fetchedAt: Date | null;
  /** Last fetch problem, if the most recent attempt failed. */
  error: string | null;
};

function readEvents(json: unknown): BankHolidayEvent[] {
  if (!Array.isArray(json)) return [];
  return json.filter(
    (e): e is BankHolidayEvent => Boolean(e) && typeof (e as BankHolidayEvent).date === "string" && typeof (e as BankHolidayEvent).title === "string"
  );
}

async function fetchFromGovUk(): Promise<BankHolidayEvent[]> {
  const res = await fetch(SOURCE_URL, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`GOV.UK returned ${res.status}`);
  const events = parseGovUkBankHolidays(await res.json(), DIVISION);
  if (events.length === 0) throw new Error("GOV.UK's file had no England & Wales dates");
  return events;
}

/** Refreshes now (used lazily and by the settings page's "Refresh" button). Never throws. */
export async function refreshBankHolidays(): Promise<BankHolidayStatus> {
  const now = new Date();
  try {
    const events = await fetchFromGovUk();
    const row = await db.bankHolidayCache.upsert({
      where: { id: DIVISION },
      create: { id: DIVISION, events, fetchedAt: now, lastAttemptAt: now, lastError: null },
      update: { events, fetchedAt: now, lastAttemptAt: now, lastError: null },
    });
    return { events: readEvents(row.events), fetchedAt: row.fetchedAt, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Couldn't fetch the bank holiday list";
    try {
      const row = await db.bankHolidayCache.upsert({
        where: { id: DIVISION },
        create: { id: DIVISION, lastAttemptAt: now, lastError: message },
        update: { lastAttemptAt: now, lastError: message },
      });
      return { events: readEvents(row.events), fetchedAt: row.fetchedAt, error: message };
    } catch {
      return { events: [], fetchedAt: null, error: message };
    }
  }
}

/** The cached list, refreshed first if it is over a month old (or missing). Never throws. */
export async function getBankHolidays(): Promise<BankHolidayStatus> {
  try {
    const row = await db.bankHolidayCache.findUnique({ where: { id: DIVISION } });
    const now = Date.now();
    const stale = !row?.fetchedAt || now - row.fetchedAt.getTime() > REFRESH_AFTER_MS;
    const recentlyFailed = row?.lastAttemptAt && row.lastError && now - row.lastAttemptAt.getTime() < RETRY_FAILED_AFTER_MS;
    if (stale && !recentlyFailed) return refreshBankHolidays();
    return { events: readEvents(row?.events), fetchedAt: row?.fetchedAt ?? null, error: row?.lastError ?? null };
  } catch {
    return { events: [], fetchedAt: null, error: "Bank holidays unavailable right now" };
  }
}
