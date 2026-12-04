import type { AbsenceKind } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import {
  availableOperativeDays, toIsoDate, type CapacityAbsence, type CapacityOperative, type CapacityResult,
  type IsoDate, type WorkingPattern,
} from "@/lib/crew-capacity";
import { getBankHolidays } from "@/services/bank-holiday.service";

// Phase 3, section 1 -- operatives, the working pattern and days off. The
// rules themselves live in the pure src/lib/crew-capacity.ts; this file only
// loads their inputs.

export type CrewSettings = WorkingPattern & {
  workingDayHours: number;
  /** date -> title, for warnings and calendar shading. */
  bankHolidayTitles: Record<IsoDate, string>;
  bankHolidaysFetchedAt: Date | null;
  bankHolidayError: string | null;
  planMetresPerManDay: number | null;
  planBathroomsPerManDay: number | null;
};

export type OperativeOption = { id: string; name: string; createdAt: Date };

export type AbsenceItem = {
  id: string;
  userId: string;
  userName: string;
  startDate: IsoDate;
  endDate: IsoDate;
  kind: AbsenceKind;
  note: string | null;
  createdById: string | null;
};

export async function getCrewSettings(): Promise<CrewSettings> {
  const [org, bh] = await Promise.all([
    db.organisation.findUniqueOrThrow({ where: { id: ORG_ID }, select: { workingWeekdays: true, workingDayHours: true, countBankHolidays: true, planMetresPerManDay: true, planBathroomsPerManDay: true } }),
    getBankHolidays(),
  ]);
  const weekdays = (org.workingWeekdays ?? []).filter((d) => d >= 1 && d <= 7);
  return {
    workingWeekdays: weekdays.length ? weekdays : [1, 2, 3, 4, 5],
    workingDayHours: Number(org.workingDayHours) || 8,
    countBankHolidays: org.countBankHolidays,
    bankHolidays: bh.events.map((e) => e.date),
    bankHolidayTitles: Object.fromEntries(bh.events.map((e) => [e.date, e.title])),
    bankHolidaysFetchedAt: bh.fetchedAt,
    bankHolidayError: bh.error,
    planMetresPerManDay: org.planMetresPerManDay != null ? Number(org.planMetresPerManDay) : null,
    planBathroomsPerManDay: org.planBathroomsPerManDay != null ? Number(org.planBathroomsPerManDay) : null,
  };
}

export async function saveCrewSettings(input: { workingWeekdays: number[]; workingDayHours: number; countBankHolidays: boolean; planMetresPerManDay: number | null; planBathroomsPerManDay: number | null }): Promise<void> {
  await db.organisation.update({
    where: { id: ORG_ID },
    data: { workingWeekdays: Array.from(new Set(input.workingWeekdays)).sort((a, b) => a - b), workingDayHours: input.workingDayHours, countBankHolidays: input.countBankHolidays, planMetresPerManDay: input.planMetresPerManDay, planBathroomsPerManDay: input.planBathroomsPerManDay },
  });
}

/** Active users who "work on the tools" -- calendar rows, crew pickers, utilisation. */
export async function listOperatives(): Promise<OperativeOption[]> {
  return db.user.findMany({
    where: { organisationId: ORG_ID, active: true, isOperative: true },
    select: { id: true, name: true, createdAt: true },
    orderBy: { name: "asc" },
  });
}

export async function isActiveOperative(userId: string): Promise<boolean> {
  const n = await db.user.count({ where: { id: userId, organisationId: ORG_ID, active: true, isOperative: true } });
  return n > 0;
}

export async function setUserOperative(userId: string, isOperative: boolean): Promise<void> {
  await db.user.update({ where: { id: userId }, data: { isOperative } });
}

function dateOnly(d: IsoDate): Date {
  return new Date(`${d}T00:00:00.000Z`);
}

/** Absences overlapping [start, end] (inclusive), optionally for one user. */
export async function listAbsences(start: IsoDate, end: IsoDate, userId?: string): Promise<AbsenceItem[]> {
  const rows = await db.staffAbsence.findMany({
    where: {
      organisationId: ORG_ID,
      deletedAt: null,
      startDate: { lte: dateOnly(end) },
      endDate: { gte: dateOnly(start) },
      ...(userId ? { userId } : {}),
    },
    select: { id: true, userId: true, startDate: true, endDate: true, kind: true, note: true, createdById: true, user: { select: { name: true } } },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id, userId: r.userId, userName: r.user.name, startDate: toIsoDate(r.startDate), endDate: toIsoDate(r.endDate),
    kind: r.kind, note: r.note, createdById: r.createdById,
  }));
}

export async function createAbsence(input: { userId: string; startDate: IsoDate; endDate: IsoDate; kind: AbsenceKind; note: string | null; createdById: string | null }): Promise<{ id: string }> {
  const row = await db.staffAbsence.create({
    data: {
      organisationId: ORG_ID, userId: input.userId, startDate: dateOnly(input.startDate), endDate: dateOnly(input.endDate),
      kind: input.kind, note: input.note, createdById: input.createdById,
    },
    select: { id: true },
  });
  return row;
}

export async function getAbsence(id: string): Promise<{ id: string; userId: string; kind: AbsenceKind } | null> {
  return db.staffAbsence.findFirst({ where: { id, organisationId: ORG_ID, deletedAt: null }, select: { id: true, userId: true, kind: true } });
}

export async function deleteAbsence(id: string): Promise<void> {
  await db.staffAbsence.update({ where: { id }, data: { deletedAt: new Date() } });
}

/** Operatives as capacity inputs: counted from the day their account was created. */
export function toCapacityOperatives(ops: OperativeOption[]): CapacityOperative[] {
  return ops.map((o) => ({ userId: o.id, activeFrom: toIsoDate(o.createdAt) }));
}

export async function getCapacity(start: IsoDate, end: IsoDate, userIds?: string[]): Promise<{ result: CapacityResult; settings: CrewSettings; absences: AbsenceItem[]; operatives: OperativeOption[] }> {
  const [settings, allOps, absences] = await Promise.all([getCrewSettings(), listOperatives(), listAbsences(start, end)]);
  const operatives = userIds ? allOps.filter((o) => userIds.includes(o.id)) : allOps;
  const capAbsences: CapacityAbsence[] = absences.map((a) => ({ userId: a.userId, startDate: a.startDate, endDate: a.endDate }));
  const result = availableOperativeDays(start, end, toCapacityOperatives(operatives), capAbsences, settings);
  return { result, settings, absences, operatives };
}
