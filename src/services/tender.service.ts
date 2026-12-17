import type { Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { addWorkingDays } from "@/lib/crew-capacity";
import { dateToUkWallTime, ukWallTimeToDate } from "@/lib/crew-booking";
import {
  TENDER_DEFAULT_TIME, stageAfterSubmit, tenderAlertLevel, tenderCountdown, tenderDaysLeft, tenderIsUrgent, tenderPrepDate, tenderPrepTitle, type TenderAlertLevel, type TenderSubmitStage,
} from "@/lib/tender-math";
import { getCrewSettings } from "@/services/crew.service";
import { ukToday } from "@/services/follow-up.service";
import { moveEnquiry } from "@/services/enquiry.service";
import type { enquiryStages } from "@/validators/enquiry";
import type { TenderInput } from "@/validators/enquiry";

// Phase 4B, section 4 -- tender due dates on commercial enquiries. Rules in
// src/lib/tender-math.ts. One "Prepare tender" follow-up per open tender
// (source TENDER), kept in step with the due date here and closed when the
// tender is submitted.

export type TenderItem = {
  id: string;
  name: string;
  company: string | null;
  customerName: string | null;
  reference: string | null;
  portal: string | null;
  stage: string;
  dueAt: Date;
  /** UK date and time of the deadline. */
  dueDate: string;
  dueTime: string;
  daysLeft: number;
  countdown: string;
  urgent: boolean;
  overdue: boolean;
  alert: TenderAlertLevel | null;
};

const who = (e: { company: string | null; name: string; customer: { name: string; company: string | null } | null }) => e.customer?.company || e.company || e.customer?.name || e.name;

function toItem(e: { id: string; name: string; company: string | null; stage: string; tenderReference: string | null; tenderPortal: string | null; tenderDueAt: Date | null; tenderSubmittedAt: Date | null; customer: { name: string; company: string | null } | null }, today: string): TenderItem {
  const due = dateToUkWallTime(e.tenderDueAt as Date);
  const submitted = e.tenderSubmittedAt != null;
  const daysLeft = tenderDaysLeft(due.date, today);
  return {
    id: e.id,
    name: e.name,
    company: e.company,
    customerName: e.customer ? e.customer.company || e.customer.name : null,
    reference: e.tenderReference,
    portal: e.tenderPortal,
    stage: e.stage,
    dueAt: e.tenderDueAt as Date,
    dueDate: due.date,
    dueTime: due.time,
    daysLeft,
    countdown: tenderCountdown(due.date, due.time, today, submitted),
    urgent: tenderIsUrgent(due.date, today, submitted),
    overdue: !submitted && daysLeft < 0,
    alert: tenderAlertLevel(due.date, today, submitted),
  };
}

const tenderSelect = {
  id: true, name: true, company: true, stage: true, tenderReference: true, tenderPortal: true, tenderDueAt: true, tenderSubmittedAt: true,
  customer: { select: { name: true, company: true } },
} as const;

/** Open tenders (not submitted, with a due date), soonest first. Respects the sector switch like the rest of the enquiry data. */
export async function listOpenTenders(sector?: Sector): Promise<TenderItem[]> {
  const today = ukToday();
  const rows = await db.enquiry.findMany({
    where: { organisationId: ORG_ID, isTender: true, tenderSubmittedAt: null, tenderDueAt: { not: null }, stage: { notIn: ["REJECTED", "ACCEPTED", "BOOKED", "COMPLETED"] }, ...(sector ? { sector } : {}) },
    select: tenderSelect,
    orderBy: { tenderDueAt: "asc" },
    take: 200,
  });
  return rows.map((r) => toItem(r, today));
}

/** Tender line for one enquiry (the enquiry page and board badge). */
export function tenderItemFor(e: Parameters<typeof toItem>[0]): TenderItem | null {
  return e.tenderDueAt ? toItem(e, ukToday()) : null;
}

/** Keeps the one open "Prepare tender" follow-up in step: created / moved when there's an open deadline, removed when there isn't. */
async function syncPrepFollowUp(enquiryId: string, actorId: string | null, dueChanged = true): Promise<{ id: string; dueDate: string } | null> {
  const e = await db.enquiry.findUniqueOrThrow({
    where: { id: enquiryId },
    select: { name: true, company: true, isTender: true, tenderDueAt: true, tenderSubmittedAt: true, tenderReference: true, assignedToId: true, customer: { select: { name: true, company: true } } },
  });
  const open = await db.followUp.findMany({ where: { enquiryId, source: "TENDER", completedAt: null, deletedAt: null }, select: { id: true, dueDate: true, title: true }, orderBy: { createdAt: "asc" } });
  if (!e.isTender || !e.tenderDueAt || e.tenderSubmittedAt) {
    if (open.length) await db.followUp.updateMany({ where: { id: { in: open.map((f) => f.id) } }, data: { deletedAt: new Date() } });
    return null;
  }
  const today = ukToday();
  const pattern = await getCrewSettings();
  const dueYmd = dateToUkWallTime(e.tenderDueAt).date;
  const prep = tenderPrepDate(dueYmd, today, (d, n) => addWorkingDays(d, n, pattern));
  const title = tenderPrepTitle(e.tenderReference, who(e));
  const note = `Tender due ${new Date(`${dueYmd}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })} ${dateToUkWallTime(e.tenderDueAt).time}.`;
  const dueDate = new Date(`${prep}T00:00:00Z`);
  const [keep, ...extra] = open;
  if (extra.length) await db.followUp.updateMany({ where: { id: { in: extra.map((f) => f.id) } }, data: { deletedAt: new Date() } });
  if (keep) {
    // Moved only when the deadline moved (or a snooze has pushed it past the deadline) -- otherwise a
    // snooze by hand is left alone and only the wording is refreshed.
    const keepYmd = keep.dueDate.toISOString().slice(0, 10);
    const move = dueChanged || keepYmd > dueYmd;
    if (move) await db.followUp.update({ where: { id: keep.id }, data: { dueDate, title, note, snoozedFrom: null } });
    else if (keep.title !== title) await db.followUp.update({ where: { id: keep.id }, data: { title, note } });
    return { id: keep.id, dueDate: move ? prep : keepYmd };
  }
  const f = await db.followUp.create({
    data: { organisationId: ORG_ID, enquiryId, kind: "OTHER", source: "TENDER", title, note, dueDate, assignedToId: e.assignedToId ?? actorId, createdById: actorId },
    select: { id: true },
  });
  return { id: f.id, dueDate: prep };
}

export type TenderChange = {
  before: { isTender: boolean; tenderDueAt: Date | null; tenderReference: string | null; tenderPortal: string | null };
  after: { isTender: boolean; tenderDueAt: Date | null; tenderReference: string | null; tenderPortal: string | null };
  prepFollowUp: { id: string; dueDate: string } | null;
};

/** Saves the tender panel. Turning tender off keeps the typed details (so it can be turned back on) but stops the reminders. */
export async function saveEnquiryTender(enquiryId: string, input: TenderInput, actorId: string | null): Promise<TenderChange> {
  const before = await db.enquiry.findFirstOrThrow({ where: { id: enquiryId, organisationId: ORG_ID }, select: { isTender: true, tenderDueAt: true, tenderReference: true, tenderPortal: true } });
  const tenderDueAt = input.dueDate ? ukWallTimeToDate(input.dueDate, input.dueTime ?? TENDER_DEFAULT_TIME) : null;
  const after = await db.enquiry.update({
    where: { id: enquiryId },
    data: { isTender: input.isTender, tenderDueAt, tenderReference: input.reference, tenderPortal: input.portal },
    select: { isTender: true, tenderDueAt: true, tenderReference: true, tenderPortal: true },
  });
  const dueChanged = !before.isTender || (before.tenderDueAt?.getTime() ?? null) !== (after.tenderDueAt?.getTime() ?? null);
  const prepFollowUp = await syncPrepFollowUp(enquiryId, actorId, dueChanged);
  return { before, after, prepFollowUp };
}

/**
 * "Mark submitted": records when, moves the enquiry to Quoted or Waiting
 * for decision (never backwards), closes the prep follow-up. From then on
 * no alerts, no countdown. Submitting twice keeps the first time.
 */
export async function markTenderSubmitted(enquiryId: string, picked: TenderSubmitStage, actorId: string | null): Promise<{ submittedAt: Date; fromStage: string; toStage: string; alreadySubmitted: boolean }> {
  const e = await db.enquiry.findFirstOrThrow({ where: { id: enquiryId, organisationId: ORG_ID }, select: { stage: true, tenderSubmittedAt: true, isTender: true } });
  if (!e.isTender) throw new Error("This enquiry isn't marked as a tender.");
  const submittedAt = e.tenderSubmittedAt ?? new Date();
  if (!e.tenderSubmittedAt) await db.enquiry.update({ where: { id: enquiryId }, data: { tenderSubmittedAt: submittedAt } });
  const toStage = stageAfterSubmit(e.stage, picked);
  if (toStage !== e.stage) await moveEnquiry(enquiryId, toStage as (typeof enquiryStages)[number], Number.MAX_SAFE_INTEGER);
  await db.followUp.updateMany({ where: { enquiryId, source: "TENDER", completedAt: null, deletedAt: null }, data: { completedAt: new Date(), completedById: actorId } });
  return { submittedAt, fromStage: e.stage, toStage, alreadySubmitted: e.tenderSubmittedAt != null };
}

/** Undo a mis-tap: clears the submitted time and puts the prep reminder back if the deadline is still ahead. The stage is left as it is. */
export async function reopenTender(enquiryId: string, actorId: string | null): Promise<void> {
  await db.enquiry.update({ where: { id: enquiryId }, data: { tenderSubmittedAt: null } });
  const e = await db.enquiry.findUniqueOrThrow({ where: { id: enquiryId }, select: { tenderDueAt: true } });
  if (e.tenderDueAt && dateToUkWallTime(e.tenderDueAt).date >= ukToday()) await syncPrepFollowUp(enquiryId, actorId);
}

/** The open "Prepare tender" follow-up's date, if any (shown on the enquiry's Tender panel). */
export async function getTenderPrepDate(enquiryId: string): Promise<string | null> {
  const f = await db.followUp.findFirst({ where: { enquiryId, source: "TENDER", completedAt: null, deletedAt: null }, select: { dueDate: true }, orderBy: { dueDate: "asc" } });
  return f ? f.dueDate.toISOString().slice(0, 10) : null;
}
