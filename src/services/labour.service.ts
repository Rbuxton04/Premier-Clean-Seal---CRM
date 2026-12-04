import type { LabourSource, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { toIsoDate, type IsoDate } from "@/lib/crew-capacity";
import { hasDuplicateLabour, isValidHours, labourTotals, prefillLabour, type LabourTotals } from "@/lib/labour-math";
import { getCrewSettings, listOperatives, type OperativeOption } from "@/services/crew.service";

// Phase 3, section 3 -- JobLabour: who actually worked, when, for how long.
// Maths in the pure src/lib/labour-math.ts. Rows with hours 0 (a My day
// Start not yet finished) are kept but count for nothing.

export type LabourRow = {
  id: string;
  jobId: string;
  userId: string;
  userName: string;
  date: IsoDate;
  hours: number;
  source: LabourSource;
  startedAt: Date | null;
  finishedAt: Date | null;
  note: string | null;
};

export type LabourInputRow = { userId: string; date: IsoDate; hours: number; note?: string | null; source?: LabourSource };

export type JobLabourSummary = {
  recorded: boolean;
  rows: LabourRow[];
  totals: LabourTotals;
  workingDayHours: number;
};

export type LabourPrefill = {
  rows: Array<{ userId: string; date: IsoDate; hours: number; source: LabourSource }>;
  workingDayHours: number;
  operatives: OperativeOption[];
  bathrooms: number;
};

type Tx = Prisma.TransactionClient;

const labourSelect = {
  id: true, jobId: true, userId: true, date: true, hours: true, source: true, startedAt: true, finishedAt: true, note: true,
  user: { select: { name: true } },
} as const;

function dateOnly(d: IsoDate): Date {
  return new Date(`${d}T00:00:00.000Z`);
}

function toRow(r: { id: string; jobId: string; userId: string; date: Date; hours: Prisma.Decimal; source: LabourSource; startedAt: Date | null; finishedAt: Date | null; note: string | null; user: { name: string } }): LabourRow {
  return {
    id: r.id, jobId: r.jobId, userId: r.userId, userName: r.user.name, date: toIsoDate(r.date), hours: Number(r.hours),
    source: r.source, startedAt: r.startedAt, finishedAt: r.finishedAt, note: r.note,
  };
}

export async function listLabourForJob(jobId: string, client: Tx | typeof db = db): Promise<LabourRow[]> {
  const rows = await client.jobLabour.findMany({
    where: { jobId, organisationId: ORG_ID, deletedAt: null },
    select: labourSelect,
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(toRow);
}

/** Room visits logged against the job -- the "bathrooms" in bathrooms per man-day. */
export async function countRoomVisits(jobId: string): Promise<number> {
  return db.roomVisit.count({ where: { jobId } });
}

export async function getJobLabourSummary(jobId: string, metresInstalled: number | null): Promise<JobLabourSummary> {
  const [rows, settings, bathrooms] = await Promise.all([listLabourForJob(jobId), getCrewSettings(), countRoomVisits(jobId)]);
  const counted = rows.filter((r) => r.hours > 0);
  return {
    recorded: counted.length > 0,
    rows,
    totals: labourTotals(counted, settings.workingDayHours, { metres: metresInstalled, bathrooms }),
    workingDayHours: settings.workingDayHours,
  };
}

/** The completion step's starting rows: bookings at a full working day, My day hours where logged. */
export async function getLabourPrefill(jobId: string): Promise<LabourPrefill> {
  const [bookings, existing, settings, operatives, bathrooms] = await Promise.all([
    db.jobBooking.findMany({ where: { jobId, organisationId: ORG_ID }, select: { userId: true, date: true } }),
    listLabourForJob(jobId),
    getCrewSettings(),
    listOperatives(),
    countRoomVisits(jobId),
  ]);
  const myDay = existing.filter((r) => r.hours > 0).map((r) => ({ userId: r.userId, date: r.date, hours: r.hours }));
  const rows = prefillLabour(bookings.map((b) => ({ userId: b.userId, date: toIsoDate(b.date) })), myDay, settings.workingDayHours).map((r) => ({
    ...r,
    // An existing MANUAL row (an earlier save) keeps its source.
    source: (existing.find((e) => e.userId === r.userId && e.date === r.date && e.hours > 0)?.source ?? r.source) as LabourSource,
  }));
  return { rows, workingDayHours: settings.workingDayHours, operatives, bathrooms };
}

export function validateLabourRows(rows: LabourInputRow[]): string | null {
  for (const r of rows) {
    if (!r.userId) return "Every labour row needs an operative.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return "Every labour row needs a date.";
    if (!isValidHours(r.hours)) return "Hours must be more than 0 and at most 24 (two decimal places).";
  }
  if (hasDuplicateLabour(rows)) return "The same operative appears twice on one day -- combine them into one row.";
  return null;
}

/**
 * Makes the job's labour exactly `rows` (one per operative per day):
 * matching rows are updated (a My day row keeps its start/finish times;
 * its source becomes MANUAL if the hours were changed), new ones created,
 * missing ones soft-deleted. Returns the before/after for the audit log.
 */
export async function replaceJobLabour(jobId: string, rows: LabourInputRow[], actorId: string | null, client?: Tx): Promise<{ before: LabourInputRow[]; after: LabourInputRow[] }> {
  const work = async (tx: Tx) => {
    const current = await listLabourForJob(jobId, tx);
    const before = current.map((c) => ({ userId: c.userId, date: c.date, hours: c.hours, note: c.note, source: c.source }));
    const keep = new Set<string>();
    for (const r of rows) {
      const match = current.find((c) => c.userId === r.userId && c.date === r.date);
      if (match) {
        keep.add(match.id);
        const changed = match.hours !== r.hours;
        await tx.jobLabour.update({
          where: { id: match.id },
          data: {
            hours: r.hours,
            note: r.note ?? match.note,
            source: r.source ?? (changed ? "MANUAL" : match.source),
            finishedAt: match.startedAt && !match.finishedAt ? new Date() : undefined,
          },
        });
      } else {
        await tx.jobLabour.create({
          data: { organisationId: ORG_ID, jobId, userId: r.userId, date: dateOnly(r.date), hours: r.hours, note: r.note ?? null, source: r.source ?? "MANUAL", createdById: actorId },
        });
      }
    }
    const drop = current.filter((c) => !keep.has(c.id)).map((c) => c.id);
    if (drop.length) await tx.jobLabour.updateMany({ where: { id: { in: drop } }, data: { deletedAt: new Date() } });
    return { before, after: rows.map((r) => ({ userId: r.userId, date: r.date, hours: r.hours, note: r.note ?? null, source: r.source ?? "MANUAL" })) };
  };
  return client ? work(client) : db.$transaction(work);
}

// ------------------------------------------------------------------ My day

export type MyDayLabour = { id: string; jobId: string; startedAt: Date | null; finishedAt: Date | null; hours: number; source: LabourSource };

export async function listMyDayLabour(userId: string, date: IsoDate): Promise<MyDayLabour[]> {
  const rows = await db.jobLabour.findMany({
    where: { organisationId: ORG_ID, userId, date: dateOnly(date), deletedAt: null },
    select: { id: true, jobId: true, startedAt: true, finishedAt: true, hours: true, source: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({ ...r, hours: Number(r.hours) }));
}

/** My day Start: the operative's row for that job and day, with startedAt (hours stay 0 until Finish). */
export async function startMyDay(jobId: string, userId: string, date: IsoDate, at: Date): Promise<void> {
  const existing = await db.jobLabour.findFirst({ where: { organisationId: ORG_ID, jobId, userId, date: dateOnly(date), deletedAt: null }, select: { id: true, startedAt: true } });
  if (existing) {
    if (!existing.startedAt) await db.jobLabour.update({ where: { id: existing.id }, data: { startedAt: at, finishedAt: null } });
    return;
  }
  await db.jobLabour.create({ data: { organisationId: ORG_ID, jobId, userId, date: dateOnly(date), hours: 0, source: "MY_DAY", startedAt: at, createdById: userId } });
}

/** My day Finish (or a manual adjustment): sets the hours and finish time. Creates the row if Start was never pressed. */
export async function finishMyDay(jobId: string, userId: string, date: IsoDate, hours: number, at: Date, manual: boolean): Promise<void> {
  const existing = await db.jobLabour.findFirst({ where: { organisationId: ORG_ID, jobId, userId, date: dateOnly(date), deletedAt: null }, select: { id: true } });
  const source: LabourSource = manual ? "MANUAL" : "MY_DAY";
  if (existing) {
    await db.jobLabour.update({ where: { id: existing.id }, data: { hours, finishedAt: at, source } });
    return;
  }
  await db.jobLabour.create({ data: { organisationId: ORG_ID, jobId, userId, date: dateOnly(date), hours, source, finishedAt: at, createdById: userId } });
}

/** How many completed jobs have no labour recorded (excluded from man-day figures). */
export async function countCompletedWithoutLabour(where: Prisma.JobWhereInput = {}): Promise<number> {
  return db.job.count({ where: { organisationId: ORG_ID, deletedAt: null, status: "COMPLETED", labour: { none: { deletedAt: null, hours: { gt: 0 } } }, ...where } });
}
