// Phase 4A, section 1 -- the shared follow-up list's grouping and ordering.
// Pure (no DB, no Next, no imports) so the /follow-ups page, the dashboard
// card, My day, the nav badge and scripts/check-follow-up-math.mjs all use
// exactly the same rules. Dates are plain "YYYY-MM-DD" strings (UTC-based
// arithmetic); "today" is always the caller's UK date.

export type IsoDate = string;

export type FollowUpBucket = "overdue" | "today" | "thisWeek" | "later" | "done";

export const FOLLOW_UP_BUCKETS: FollowUpBucket[] = ["overdue", "today", "thisWeek", "later", "done"];

export const followUpBucketLabels: Record<FollowUpBucket, string> = {
  overdue: "Overdue",
  today: "Today",
  thisWeek: "This week",
  later: "Later",
  done: "Done (last 30 days)",
};

export type GroupableFollowUp = {
  dueDate: IsoDate;
  completedAt: Date | null;
  assignedToId: string | null;
  createdAt: Date;
};

const DAY_MS = 86_400_000;

function toMs(d: IsoDate): number {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day);
}

function fromMs(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The Sunday that ends today's Monday-to-Sunday week (today itself when it is a Sunday). */
export function endOfWeek(today: IsoDate): IsoDate {
  const js = new Date(toMs(today)).getUTCDay(); // 0 = Sunday
  const daysToSunday = js === 0 ? 0 : 7 - js;
  return fromMs(toMs(today) + daysToSunday * DAY_MS);
}

/** Which group a follow-up belongs in. "This week" runs from tomorrow to this Sunday. */
export function followUpBucket(dueDate: IsoDate, today: IsoDate, completed: boolean): FollowUpBucket {
  if (completed) return "done";
  if (dueDate < today) return "overdue";
  if (dueDate === today) return "today";
  if (dueDate <= endOfWeek(today)) return "thisWeek";
  return "later";
}

/** Open ones: earliest due first, then the viewer's own, then oldest created. */
export function compareOpen(a: GroupableFollowUp, b: GroupableFollowUp, meId?: string | null): number {
  if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  if (meId) {
    const am = a.assignedToId === meId ? 0 : 1;
    const bm = b.assignedToId === meId ? 0 : 1;
    if (am !== bm) return am - bm;
  }
  return a.createdAt.getTime() - b.createdAt.getTime();
}

export function groupFollowUps<T extends GroupableFollowUp>(items: T[], today: IsoDate, meId?: string | null): Record<FollowUpBucket, T[]> {
  const out: Record<FollowUpBucket, T[]> = { overdue: [], today: [], thisWeek: [], later: [], done: [] };
  for (const it of items) out[followUpBucket(it.dueDate, today, it.completedAt != null)].push(it);
  for (const b of ["overdue", "today", "thisWeek", "later"] as const) out[b].sort((x, y) => compareOpen(x, y, meId));
  out.done.sort((x, y) => (y.completedAt?.getTime() ?? 0) - (x.completedAt?.getTime() ?? 0));
  return out;
}

/**
 * The dashboard card: open follow-ups that are overdue or due today, the
 * viewer's own first, then by due date (oldest overdue first).
 */
export function dueTodayList<T extends GroupableFollowUp>(items: T[], today: IsoDate, meId: string | null): T[] {
  return items
    .filter((i) => i.completedAt == null && i.dueDate <= today)
    .sort((a, b) => {
      if (meId) {
        const am = a.assignedToId === meId ? 0 : 1;
        const bm = b.assignedToId === meId ? 0 : 1;
        if (am !== bm) return am - bm;
      }
      return compareOpen(a, b, meId);
    });
}

/** "3 days overdue" / "Due today" / "Due Fri 11 Dec" -- for list rows. */
export function dueLabel(dueDate: IsoDate, today: IsoDate): string {
  if (dueDate === today) return "Due today";
  const diff = Math.round((toMs(dueDate) - toMs(today)) / DAY_MS);
  if (diff < 0) return `${-diff} day${diff === -1 ? "" : "s"} overdue`;
  if (diff === 1) return "Due tomorrow";
  return `Due ${new Date(toMs(dueDate)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}`;
}

/** Calendar days from a to b (b - a), for "viewed 4 days ago". */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return Math.round((toMs(b) - toMs(a)) / DAY_MS);
}

/** A phone number as a tel: href (digits and a leading + only), or null if there aren't enough digits to dial. */
export function telHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const n = phone.replace(/[^\d+]/g, "");
  return n.replace(/\D/g, "").length >= 6 ? `tel:${n}` : null;
}
