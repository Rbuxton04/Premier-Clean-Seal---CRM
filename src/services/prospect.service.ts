import type { Prisma, ProspectActivityKind, ProspectOutcome, ProspectStage, ProspectType } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { addWorkingDays, isWorkingDay, toIsoDate, type IsoDate } from "@/lib/crew-capacity";
import { dateToUkWallTime } from "@/lib/crew-booking";
import {
  activeStages, boardColumn, isContactActivity, isRecontactDue, outreachRule, prospectStageLabels,
  TRY_AGAIN_WORKING_DAYS, type BoardColumn, type RuleResult,
} from "@/lib/outreach-rules";
import { normaliseOutreachTemplates, normaliseWeeklyTargets, type OutreachTemplate, type WeeklyTargets } from "@/lib/outreach-templates";
import { getCrewSettings } from "@/services/crew.service";
import { createFollowUp, ukToday } from "@/services/follow-up.service";
import { sourceIdForKind } from "@/services/lead-source.service";
import { convertToExistingCustomer, convertToNewCustomer } from "@/services/enquiry.service";
import type { ConvertToEnquiryInput, LogActivityInput, NewProspectInput, ProspectContactInput, ProspectFormInput, StageChangeInput } from "@/validators/prospect";

// Phase 4B -- commercial outreach. Prospects are organisations being worked
// towards becoming customers. What happens after an activity is logged (the
// email -> call rhythm) is decided by outreachRule() in
// src/lib/outreach-rules.ts; this file only turns its answer into rows.
// Hotel prospects LINK to HotelProperty / HotelGroup -- no hotel data is
// copied except as a starting point (name, town, rooms, site contact).

export type ProspectContactItem = {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  notes: string | null;
};

export type ProspectActivityItem = {
  id: string;
  kind: ProspectActivityKind;
  outcome: ProspectOutcome | null;
  summary: string | null;
  fromStage: ProspectStage | null;
  toStage: ProspectStage | null;
  occurredAt: Date;
  contactName: string | null;
  createdByName: string | null;
};

export type ProspectCard = {
  id: string;
  name: string;
  type: ProspectType;
  stage: ProspectStage;
  /** Where it shows on the board today (a NOT_NOW prospect whose date has come is back in CONTACTED). */
  column: BoardColumn;
  town: string | null;
  region: string | null;
  postcode: string | null;
  estimatedAnnualValue: number | null;
  rooms: number | null;
  ownerId: string | null;
  ownerName: string | null;
  primaryContact: { name: string; role: string | null; phone: string | null; email: string | null } | null;
  lastContact: { kind: ProspectActivityKind; date: IsoDate } | null;
  nextActionDate: IsoDate | null;
  notNowUntil: IsoDate | null;
  /** Open follow-ups due today or earlier. */
  dueFollowUps: number;
  source: string | null;
  createdAt: Date;
};

export type ProspectDetail = ProspectCard & {
  website: string | null;
  notes: string | null;
  lostReason: string | null;
  hotelProperty: { id: string; name: string; totalBedrooms: number | null; resealIntervalMonths: number } | null;
  hotelGroup: { id: string; name: string } | null;
  customer: { id: string; name: string; company: string | null } | null;
  referralPartner: { id: string; name: string } | null;
  contacts: ProspectContactItem[];
  activities: ProspectActivityItem[];
  enquiries: Array<{ id: string; createdAt: Date; stage: string }>;
};

export type ProspectFilters = { type?: ProspectType; region?: string; ownerId?: string; needsAction?: boolean; q?: string };

export type LogActivityOutcome = {
  activityId: string;
  rule: RuleResult;
  /** The follow-up the rule created straight away, if any. */
  followUp: { id: string; dueDate: IsoDate; title: string } | null;
  /** The stage the rule moved the prospect to (only a booked visit does). */
  appliedStage: ProspectStage | null;
  /** Ready-made "Try again in 2 working days" date, when offered. */
  tryAgainDate: IsoDate | null;
  prospectName: string;
  contactName: string | null;
};

const dateOnly = (d: IsoDate) => new Date(`${d}T00:00:00.000Z`);
const ukDate = (d: Date) => dateToUkWallTime(d).date;
const fmtShort = (d: IsoDate) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const contactSelect = { id: true, name: true, role: true, email: true, phone: true, isPrimary: true, notes: true } satisfies Prisma.ProspectContactSelect;
const liveContacts = { where: { deletedAt: null }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: contactSelect } satisfies Prisma.Prospect$contactsArgs;

const cardSelect = {
  id: true, name: true, type: true, stage: true, town: true, region: true, postcode: true, estimatedAnnualValue: true, rooms: true,
  ownerId: true, owner: { select: { name: true } }, nextActionDate: true, notNowUntil: true, source: true, createdAt: true,
  contacts: liveContacts,
  activities: { where: { kind: { notIn: ["STAGE_CHANGE", "NOTE"] } }, orderBy: { occurredAt: "desc" }, take: 1, select: { kind: true, occurredAt: true } },
} satisfies Prisma.ProspectSelect;
type CardRow = Prisma.ProspectGetPayload<{ select: typeof cardSelect }>;

function toCard(r: CardRow, today: IsoDate, due: Map<string, number>): ProspectCard {
  const notNowUntil = r.notNowUntil ? toIsoDate(r.notNowUntil) : null;
  const primary = r.contacts[0] ?? null;
  const last = r.activities[0] ?? null;
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    stage: r.stage,
    column: boardColumn({ stage: r.stage, notNowUntil }, today),
    town: r.town,
    region: r.region,
    postcode: r.postcode,
    estimatedAnnualValue: r.estimatedAnnualValue != null ? Number(r.estimatedAnnualValue) : null,
    rooms: r.rooms,
    ownerId: r.ownerId,
    ownerName: r.owner?.name ?? null,
    primaryContact: primary ? { name: primary.name, role: primary.role, phone: primary.phone, email: primary.email } : null,
    lastContact: last && isContactActivity(last.kind) ? { kind: last.kind, date: ukDate(last.occurredAt) } : null,
    nextActionDate: r.nextActionDate ? toIsoDate(r.nextActionDate) : null,
    notNowUntil,
    dueFollowUps: due.get(r.id) ?? 0,
    source: r.source,
    createdAt: r.createdAt,
  };
}

async function dueCounts(ids: string[], today: IsoDate): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await db.followUp.groupBy({
    by: ["prospectId"],
    where: { organisationId: ORG_ID, deletedAt: null, completedAt: null, prospectId: { in: ids }, dueDate: { lte: dateOnly(today) } },
    _count: { _all: true },
  });
  return new Map(rows.filter((r) => r.prospectId).map((r) => [r.prospectId as string, r._count._all]));
}

/** The board and list view. "needsAction" = a follow-up due today or overdue, or a next action date on or before today. */
export async function listProspects(filters: ProspectFilters = {}): Promise<{ cards: ProspectCard[]; today: IsoDate }> {
  const today = ukToday();
  const q = filters.q?.trim();
  const rows = await db.prospect.findMany({
    where: {
      organisationId: ORG_ID,
      deletedAt: null,
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.region ? { region: { equals: filters.region, mode: "insensitive" } } : {}),
      ...(filters.ownerId ? { ownerId: filters.ownerId } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { town: { contains: q, mode: "insensitive" } }, { contacts: { some: { deletedAt: null, name: { contains: q, mode: "insensitive" } } } }] } : {}),
    },
    select: cardSelect,
    orderBy: [{ nextActionDate: { sort: "asc", nulls: "last" } }, { name: "asc" }],
    take: 2000,
  });
  const due = await dueCounts(rows.map((r) => r.id), today);
  let cards = rows.map((r) => toCard(r, today, due));
  if (filters.needsAction) {
    cards = cards.filter((c) => c.dueFollowUps > 0 || (c.nextActionDate != null && c.nextActionDate <= today && (activeStages as readonly string[]).includes(c.column)));
  }
  return { cards, today };
}

export async function listProspectRegions(): Promise<string[]> {
  const rows = await db.prospect.findMany({ where: { organisationId: ORG_ID, deletedAt: null, region: { not: null } }, select: { region: true }, distinct: ["region"], orderBy: { region: "asc" } });
  return rows.map((r) => r.region as string).filter(Boolean);
}

export async function getProspect(id: string): Promise<ProspectDetail | null> {
  const today = ukToday();
  const r = await db.prospect.findFirst({
    where: { id, organisationId: ORG_ID, deletedAt: null },
    select: {
      ...cardSelect,
      website: true, notes: true, lostReason: true,
      hotelProperty: { select: { id: true, name: true, totalBedrooms: true, resealIntervalMonths: true, deletedAt: true } },
      hotelGroup: { select: { id: true, name: true, deletedAt: true } },
      customer: { select: { id: true, name: true, company: true, deletedAt: true } },
      referralPartner: { select: { id: true, name: true } },
      enquiries: { select: { id: true, createdAt: true, stage: true }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!r) return null;
  const activities = await db.prospectActivity.findMany({
    where: { prospectId: id },
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
    take: 300,
    select: { id: true, kind: true, outcome: true, summary: true, fromStage: true, toStage: true, occurredAt: true, createdById: true, contact: { select: { name: true } } },
  });
  const userIds = Array.from(new Set(activities.map((a) => a.createdById).filter((x): x is string => !!x)));
  const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  const due = await dueCounts([id], today);
  return {
    ...toCard(r, today, due),
    website: r.website,
    notes: r.notes,
    lostReason: r.lostReason,
    hotelProperty: r.hotelProperty && !r.hotelProperty.deletedAt ? { id: r.hotelProperty.id, name: r.hotelProperty.name, totalBedrooms: r.hotelProperty.totalBedrooms, resealIntervalMonths: r.hotelProperty.resealIntervalMonths } : null,
    hotelGroup: r.hotelGroup && !r.hotelGroup.deletedAt ? { id: r.hotelGroup.id, name: r.hotelGroup.name } : null,
    customer: r.customer && !r.customer.deletedAt ? { id: r.customer.id, name: r.customer.name, company: r.customer.company } : null,
    referralPartner: r.referralPartner,
    contacts: r.contacts,
    activities: activities.map((a) => ({
      id: a.id, kind: a.kind, outcome: a.outcome, summary: a.summary, fromStage: a.fromStage, toStage: a.toStage, occurredAt: a.occurredAt,
      contactName: a.contact?.name ?? null, createdByName: a.createdById ? names.get(a.createdById) ?? null : null,
    })),
    enquiries: r.enquiries,
  };
}

function prospectData(input: ProspectFormInput) {
  return {
    name: input.name,
    type: input.type,
    town: input.town,
    region: input.region,
    postcode: input.postcode,
    website: input.website,
    estimatedAnnualValue: input.estimatedAnnualValue,
    rooms: input.rooms,
    source: input.source,
    notes: input.notes,
    ownerId: input.ownerId,
    hotelPropertyId: input.hotelPropertyId,
    hotelGroupId: input.hotelGroupId,
    referralPartnerId: input.referralPartnerId,
  };
}

/** Returns the existing live prospect for a hotel / group, so "Create prospect" never makes a second one. */
export async function findProspectForHotel(ref: { hotelPropertyId?: string | null; hotelGroupId?: string | null }, client: Prisma.TransactionClient | typeof db = db): Promise<{ id: string; name: string } | null> {
  if (ref.hotelPropertyId) return client.prospect.findFirst({ where: { organisationId: ORG_ID, deletedAt: null, hotelPropertyId: ref.hotelPropertyId }, select: { id: true, name: true } });
  if (ref.hotelGroupId) return client.prospect.findFirst({ where: { organisationId: ORG_ID, deletedAt: null, hotelGroupId: ref.hotelGroupId, hotelPropertyId: null }, select: { id: true, name: true } });
  return null;
}

/** Serialises prospect creation for hotels so a double-click can't make two. */
async function lockHotelProspects(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pcs-prospect-hotel'))`;
}

export async function createProspect(input: NewProspectInput, actorId: string | null): Promise<{ id: string; existing: boolean }> {
  return db.$transaction(async (tx) => {
    if (input.hotelPropertyId || input.hotelGroupId) {
      await lockHotelProspects(tx);
      const existing = await findProspectForHotel(input, tx);
      if (existing) return { id: existing.id, existing: true };
    }
    const p = await tx.prospect.create({ data: { organisationId: ORG_ID, ...prospectData(input), ownerId: input.ownerId ?? actorId }, select: { id: true } });
    if (input.contact) await tx.prospectContact.create({ data: { prospectId: p.id, ...input.contact, isPrimary: true } });
    return { id: p.id, existing: false };
  });
}

export async function updateProspect(id: string, input: ProspectFormInput): Promise<void> {
  await db.prospect.update({ where: { id }, data: prospectData(input) });
}

export async function deleteProspect(id: string): Promise<void> {
  await db.$transaction([
    db.prospect.update({ where: { id }, data: { deletedAt: new Date() } }),
    // Its open calls would otherwise sit on the follow-up list with nothing behind them.
    db.followUp.updateMany({ where: { prospectId: id, completedAt: null, deletedAt: null }, data: { deletedAt: new Date() } }),
  ]);
}

// ----- Contacts -------------------------------------------------------------

export async function addProspectContact(prospectId: string, input: ProspectContactInput): Promise<{ id: string }> {
  return db.$transaction(async (tx) => {
    const others = await tx.prospectContact.count({ where: { prospectId, deletedAt: null } });
    const isPrimary = input.isPrimary || others === 0;
    if (isPrimary) await tx.prospectContact.updateMany({ where: { prospectId }, data: { isPrimary: false } });
    return tx.prospectContact.create({ data: { prospectId, ...input, isPrimary }, select: { id: true } });
  });
}

export async function updateProspectContact(contactId: string, input: ProspectContactInput): Promise<void> {
  await db.$transaction(async (tx) => {
    const c = await tx.prospectContact.findUniqueOrThrow({ where: { id: contactId }, select: { prospectId: true } });
    if (input.isPrimary) await tx.prospectContact.updateMany({ where: { prospectId: c.prospectId, NOT: { id: contactId } }, data: { isPrimary: false } });
    await tx.prospectContact.update({ where: { id: contactId }, data: input });
  });
}

export async function getProspectContact(contactId: string): Promise<(ProspectContactItem & { prospectId: string }) | null> {
  return db.prospectContact.findFirst({ where: { id: contactId, deletedAt: null, prospect: { organisationId: ORG_ID } }, select: { ...contactSelect, prospectId: true } });
}

export const ERASED_CONTACT_NAME = "Erased contact";

/**
 * "Delete contact" -- really removes the person's details on request (the
 * same idea as eraseCustomer in gdpr.service.ts): name/role/email/phone/
 * notes are overwritten, the row is soft-deleted so activity history keeps
 * its shape, and their name is taken out of activity summaries and the
 * prospect's follow-up titles.
 */
export async function eraseProspectContact(contactId: string): Promise<{ prospectId: string } | null> {
  const c = await db.prospectContact.findFirst({ where: { id: contactId, prospect: { organisationId: ORG_ID } }, select: { prospectId: true, name: true } });
  if (!c) return null;
  const name = c.name.trim();
  await db.$transaction(async (tx) => {
    await tx.prospectContact.update({ where: { id: contactId }, data: { name: ERASED_CONTACT_NAME, role: null, email: null, phone: null, notes: null, isPrimary: false, deletedAt: new Date() } });
    if (name && name !== ERASED_CONTACT_NAME) {
      // Postgres replace() is literal (no pattern characters), so any name is safe here.
      await tx.$executeRaw`UPDATE "ProspectActivity" SET summary = replace(summary, ${name}, ${ERASED_CONTACT_NAME}) WHERE "prospectId" = ${c.prospectId} AND summary LIKE '%' || ${name} || '%'`;
      await tx.$executeRaw`UPDATE "FollowUp" SET title = replace(title, ${name}, 'the contact'), note = replace(note, ${name}, 'the contact') WHERE "prospectId" = ${c.prospectId}`;
    }
    // The next contact (if any) becomes the primary one.
    const next = await tx.prospectContact.findFirst({ where: { prospectId: c.prospectId, deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (next) await tx.prospectContact.update({ where: { id: next.id }, data: { isPrimary: true } });
  });
  return { prospectId: c.prospectId };
}

// ----- Activities and the email -> call rhythm ------------------------------

export async function getOutreachCallAfterDays(): Promise<number> {
  const org = await db.organisation.findUniqueOrThrow({ where: { id: ORG_ID }, select: { outreachCallAfterDays: true } });
  return org.outreachCallAfterDays;
}

export type OutreachSettings = { callAfterDays: number; templates: OutreachTemplate[]; targets: WeeklyTargets; templatesCustomised: boolean };

/** Settings -> Outreach (and the prospect page's "Use template"). */
export async function getOutreachSettings(): Promise<OutreachSettings> {
  const org = await db.organisation.findUniqueOrThrow({ where: { id: ORG_ID }, select: { outreachCallAfterDays: true, outreachTemplates: true, outreachWeeklyTargets: true } });
  return {
    callAfterDays: org.outreachCallAfterDays,
    templates: normaliseOutreachTemplates(org.outreachTemplates),
    targets: normaliseWeeklyTargets(org.outreachWeeklyTargets),
    templatesCustomised: org.outreachTemplates != null,
  };
}

export async function saveOutreachSettings(input: { callAfterDays: number; templates: OutreachTemplate[]; targets: WeeklyTargets }): Promise<void> {
  await db.organisation.update({
    where: { id: ORG_ID },
    data: {
      outreachCallAfterDays: input.callAfterDays,
      outreachTemplates: input.templates as unknown as Prisma.InputJsonValue,
      outreachWeeklyTargets: input.targets as unknown as Prisma.InputJsonValue,
    },
  });
}

/** The next working day on or after d (a recontact date that falls on a weekend moves to Monday). */
async function onOrAfterWorkingDay(d: IsoDate): Promise<IsoDate> {
  const pattern = await getCrewSettings();
  return isWorkingDay(d, pattern) ? d : addWorkingDays(d, 1, pattern);
}

/** The prospect's next action date = its earliest open follow-up (null when there's none). */
async function syncNextActionDate(tx: Prisma.TransactionClient, prospectId: string): Promise<void> {
  const next = await tx.followUp.findFirst({ where: { prospectId, completedAt: null, deletedAt: null }, orderBy: { dueDate: "asc" }, select: { dueDate: true } });
  await tx.prospect.update({ where: { id: prospectId }, data: { nextActionDate: next?.dueDate ?? null } });
}

/** After a follow-up linked to a prospect is added, done, snoozed or deleted from the follow-up list. */
export async function refreshProspectNextAction(prospectId: string): Promise<void> {
  await db.$transaction((tx) => syncNextActionDate(tx, prospectId));
}

async function writeStageChange(tx: Prisma.TransactionClient, prospectId: string, from: ProspectStage, to: ProspectStage, actorId: string | null, summary?: string | null): Promise<void> {
  await tx.prospectActivity.create({
    data: { prospectId, kind: "STAGE_CHANGE", fromStage: from, toStage: to, summary: summary ?? `${prospectStageLabels[from]} → ${prospectStageLabels[to]}`, createdById: actorId },
  });
}

/**
 * Logs what happened (Emailed / Called / Meeting / Note...) and applies the
 * outreach rule: an email creates the call follow-up N working days later
 * and sets the next action date to match; "send info" creates an email
 * follow-up for today; a booked visit moves the stage to Site visit. Stage
 * suggestions and offers come back to the screen -- nothing else happens
 * until someone taps them.
 */
export async function logProspectActivity(prospectId: string, input: LogActivityInput, actorId: string | null): Promise<LogActivityOutcome> {
  const pattern = await getCrewSettings();
  const today = ukToday();
  const callAfterDays = await getOutreachCallAfterDays();
  return db.$transaction(async (tx) => {
    const p = await tx.prospect.findFirstOrThrow({ where: { id: prospectId, organisationId: ORG_ID, deletedAt: null }, select: { id: true, name: true, stage: true, ownerId: true, customerId: true } });
    const contact = input.contactId
      ? await tx.prospectContact.findFirst({ where: { id: input.contactId, prospectId, deletedAt: null }, select: { id: true, name: true } })
      : await tx.prospectContact.findFirst({ where: { prospectId, deletedAt: null }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true, name: true } });
    const on = input.occurredOn ?? today;
    // A past date keeps its day; today keeps the actual time (so the timeline orders properly).
    const occurredAt = input.occurredOn && input.occurredOn !== today ? new Date(`${input.occurredOn}T12:00:00Z`) : new Date();
    const activity = await tx.prospectActivity.create({
      data: { prospectId, contactId: contact?.id ?? null, kind: input.kind, outcome: input.outcome, summary: input.summary, occurredAt, createdById: actorId },
      select: { id: true },
    });

    const rule = outreachRule({ kind: input.kind, outcome: input.outcome, stage: p.stage, callAfterDays, prospectName: p.name, contactName: contact?.name ?? null, dateLabel: fmtShort(on) });

    let followUp: LogActivityOutcome["followUp"] = null;
    if (rule.followUp && !("askDate" in rule.followUp.when)) {
      // Working days count from the day it happened, not the day it was logged.
      const due = "workingDays" in rule.followUp.when ? addWorkingDays(on, rule.followUp.when.workingDays, pattern) : today;
      const { id } = await createFollowUp(
        { dueDate: due < today ? today : due, kind: rule.followUp.kind, title: rule.followUp.title, prospectId, customerId: p.customerId, assignedToId: p.ownerId ?? actorId, source: "OUTREACH" },
        actorId,
        tx,
      );
      followUp = { id, dueDate: due < today ? today : due, title: rule.followUp.title };
    }
    // A logged call/email answers the outreach follow-ups already due for it.
    if (input.kind !== "NOTE") {
      await tx.followUp.updateMany({
        where: { prospectId, source: "OUTREACH", completedAt: null, deletedAt: null, dueDate: { lte: dateOnly(today) }, kind: input.kind === "EMAIL_SENT" ? "EMAIL" : input.kind === "MEETING" || input.kind === "SITE_VISIT" ? "VISIT" : "CALL", ...(followUp ? { NOT: { id: followUp.id } } : {}) },
        data: { completedAt: new Date(), completedById: actorId, outcome: `Logged: ${input.kind === "EMAIL_SENT" ? "emailed" : input.kind.toLowerCase().replace("_", " ")}` },
      });
    }

    let appliedStage: ProspectStage | null = null;
    if (rule.applyStage) {
      await tx.prospect.update({ where: { id: prospectId }, data: { stage: rule.applyStage, notNowUntil: null } });
      await writeStageChange(tx, prospectId, p.stage, rule.applyStage, actorId, `${prospectStageLabels[p.stage]} → ${prospectStageLabels[rule.applyStage]} (visit booked on a call)`);
      appliedStage = rule.applyStage;
    }
    await syncNextActionDate(tx, prospectId);
    return {
      activityId: activity.id,
      rule,
      followUp,
      appliedStage,
      tryAgainDate: rule.offers.includes("TRY_AGAIN") ? addWorkingDays(today, TRY_AGAIN_WORKING_DAYS, pattern) : null,
      prospectName: p.name,
      contactName: contact?.name ?? null,
    };
  });
}

/** A follow-up from a one-tap offer: "Call back on <date>" or "Try again in 2 working days". */
export async function createOutreachFollowUp(prospectId: string, input: { kind: "CALL" | "EMAIL"; dueDate: IsoDate; title: string }, actorId: string | null): Promise<{ id: string }> {
  return db.$transaction(async (tx) => {
    const p = await tx.prospect.findFirstOrThrow({ where: { id: prospectId, organisationId: ORG_ID, deletedAt: null }, select: { ownerId: true, customerId: true } });
    const res = await createFollowUp({ ...input, prospectId, customerId: p.customerId, assignedToId: p.ownerId ?? actorId, source: "OUTREACH" }, actorId, tx);
    await syncNextActionDate(tx, prospectId);
    return res;
  });
}

/**
 * Moves a prospect to a stage. NOT_NOW needs a recontact date and creates a
 * single follow-up on it (moved to a working day); LOST needs a reason; WON
 * can link the customer. Moving to a closed stage closes the prospect's
 * other open outreach follow-ups. Every move is on the timeline.
 */
export async function changeProspectStage(prospectId: string, input: StageChangeInput, actorId: string | null): Promise<{ from: ProspectStage; to: ProspectStage; followUpId: string | null }> {
  const recontactOn = input.stage === "NOT_NOW" && input.notNowUntil ? await onOrAfterWorkingDay(input.notNowUntil) : null;
  return db.$transaction(async (tx) => {
    const p = await tx.prospect.findFirstOrThrow({ where: { id: prospectId, organisationId: ORG_ID, deletedAt: null }, select: { name: true, stage: true, ownerId: true, customerId: true } });
    const to = input.stage;
    if (p.stage === to && to !== "NOT_NOW") return { from: p.stage, to, followUpId: null };
    const closing = to === "WON" || to === "LOST" || to === "NOT_NOW";
    if (closing) {
      await tx.followUp.updateMany({
        where: { prospectId, completedAt: null, deletedAt: null },
        data: { completedAt: new Date(), completedById: actorId, outcome: `Prospect moved to ${prospectStageLabels[to]}` },
      });
    }
    const customerId = to === "WON" && input.customerId ? input.customerId : p.customerId;
    await tx.prospect.update({
      where: { id: prospectId },
      data: {
        stage: to,
        notNowUntil: to === "NOT_NOW" ? dateOnly(input.notNowUntil!) : null,
        lostReason: to === "LOST" ? input.lostReason : null,
        customerId,
      },
    });
    let followUpId: string | null = null;
    if (to === "NOT_NOW" && recontactOn) {
      const res = await createFollowUp(
        { dueDate: recontactOn, kind: "CALL", title: `Recontact ${p.name} (marked "not now")`, prospectId, customerId, assignedToId: p.ownerId ?? actorId, source: "OUTREACH" },
        actorId,
        tx,
      );
      followUpId = res.id;
    }
    const why = to === "LOST" && input.lostReason ? ` — ${input.lostReason}` : to === "NOT_NOW" && input.notNowUntil ? ` — recontact ${fmtShort(input.notNowUntil)}` : "";
    await writeStageChange(tx, prospectId, p.stage, to, actorId, `${prospectStageLabels[p.stage]} → ${prospectStageLabels[to]}${why}`);
    await syncNextActionDate(tx, prospectId);
    return { from: p.stage, to, followUpId };
  });
}

/** Daily: NOT_NOW prospects whose recontact date has come move back to CONTACTED (the follow-up made at the time is the call). */
export async function runProspectRecontactCheck(now = new Date()): Promise<{ returned: number }> {
  const today = ukDate(now);
  const rows = await db.prospect.findMany({ where: { organisationId: ORG_ID, deletedAt: null, stage: "NOT_NOW", notNowUntil: { lte: dateOnly(today) } }, select: { id: true, notNowUntil: true } });
  let returned = 0;
  for (const r of rows) {
    if (!isRecontactDue({ stage: "NOT_NOW", notNowUntil: r.notNowUntil ? toIsoDate(r.notNowUntil) : null }, today)) continue;
    await db.$transaction(async (tx) => {
      const moved = await tx.prospect.updateMany({ where: { id: r.id, stage: "NOT_NOW" }, data: { stage: "CONTACTED", notNowUntil: null } });
      if (moved.count === 0) return;
      await writeStageChange(tx, r.id, "NOT_NOW", "CONTACTED", null, "Not now → Contacted (recontact date reached)");
      returned++;
    });
  }
  return { returned };
}

// ----- Hotels ---------------------------------------------------------------

export type HotelProspectPrefill = {
  name: string;
  type: ProspectType;
  town: string | null;
  region: string | null;
  postcode: string | null;
  rooms: number | null;
  hotelPropertyId: string | null;
  hotelGroupId: string | null;
  contact: { name: string; role: string | null; email: string | null; phone: string | null } | null;
  existing: { id: string; name: string } | null;
  hasCustomer: boolean;
};

/** "Create prospect" on a hotel page: name, address, rooms and the site contact, from the hotel record. */
export async function prefillFromHotelProperty(hotelPropertyId: string): Promise<HotelProspectPrefill | null> {
  const h = await db.hotelProperty.findFirst({
    where: { id: hotelPropertyId, organisationId: ORG_ID, deletedAt: null },
    select: { id: true, name: true, town: true, region: true, postcode: true, totalBedrooms: true, hotelGroupId: true, customerId: true, siteContactName: true, siteContactRole: true, siteContactEmail: true, siteContactPhone: true },
  });
  if (!h) return null;
  return {
    name: h.name, type: "HOTEL", town: h.town, region: h.region, postcode: h.postcode, rooms: h.totalBedrooms,
    hotelPropertyId: h.id, hotelGroupId: h.hotelGroupId,
    contact: h.siteContactName ? { name: h.siteContactName, role: h.siteContactRole, email: h.siteContactEmail, phone: h.siteContactPhone } : null,
    existing: await findProspectForHotel({ hotelPropertyId: h.id }),
    hasCustomer: !!h.customerId,
  };
}

export async function prefillFromHotelGroup(hotelGroupId: string): Promise<HotelProspectPrefill | null> {
  const g = await db.hotelGroup.findFirst({
    where: { id: hotelGroupId, organisationId: ORG_ID, deletedAt: null },
    select: { id: true, name: true, contactName: true, contactEmail: true, contactPhone: true, properties: { where: { deletedAt: null }, select: { totalBedrooms: true, customerId: true } } },
  });
  if (!g) return null;
  const rooms = g.properties.reduce((n, p) => n + (p.totalBedrooms ?? 0), 0);
  return {
    name: g.name, type: "HOTEL_GROUP", town: null, region: null, postcode: null, rooms: rooms || null,
    hotelPropertyId: null, hotelGroupId: g.id,
    contact: g.contactName ? { name: g.contactName, role: null, email: g.contactEmail, phone: g.contactPhone } : null,
    existing: await findProspectForHotel({ hotelGroupId: g.id }),
    hasCustomer: g.properties.some((p) => p.customerId),
  };
}

export type BulkHotelRow = { id: string; name: string; town: string | null; region: string | null; postcode: string; groupName: string | null; totalBedrooms: number | null; siteContactName: string | null };

/** Hotels with no customer and no live prospect yet -- what "Add as prospects" offers. */
export async function listHotelsWithoutProspect(): Promise<BulkHotelRow[]> {
  const rows = await db.hotelProperty.findMany({
    where: { organisationId: ORG_ID, deletedAt: null, customerId: null, prospects: { none: { deletedAt: null } } },
    select: { id: true, name: true, town: true, region: true, postcode: true, totalBedrooms: true, siteContactName: true, hotelGroup: { select: { name: true, deletedAt: true } } },
    orderBy: [{ region: "asc" }, { name: "asc" }],
  });
  return rows.map((r) => ({ id: r.id, name: r.name, town: r.town, region: r.region, postcode: r.postcode, totalBedrooms: r.totalBedrooms, siteContactName: r.siteContactName, groupName: r.hotelGroup && !r.hotelGroup.deletedAt ? r.hotelGroup.name : null }));
}

/** Bulk "Add as prospects": one TO_CONTACT prospect per hotel, skipping any that already has one or a customer. */
export async function bulkAddHotelProspects(hotelPropertyIds: string[], actorId: string | null): Promise<{ created: number; skipped: number; ids: string[] }> {
  return db.$transaction(async (tx) => {
    await lockHotelProspects(tx);
    const hotels = await tx.hotelProperty.findMany({
      where: { id: { in: hotelPropertyIds }, organisationId: ORG_ID, deletedAt: null, customerId: null, prospects: { none: { deletedAt: null } } },
      select: { id: true, name: true, town: true, region: true, postcode: true, totalBedrooms: true, hotelGroupId: true, siteContactName: true, siteContactRole: true, siteContactEmail: true, siteContactPhone: true },
    });
    const ids: string[] = [];
    for (const h of hotels) {
      const p = await tx.prospect.create({
        data: { organisationId: ORG_ID, name: h.name, type: "HOTEL", stage: "TO_CONTACT", town: h.town, region: h.region, postcode: h.postcode, rooms: h.totalBedrooms, hotelPropertyId: h.id, hotelGroupId: h.hotelGroupId, source: "Hotels list", ownerId: actorId },
        select: { id: true },
      });
      if (h.siteContactName) await tx.prospectContact.create({ data: { prospectId: p.id, name: h.siteContactName, role: h.siteContactRole, email: h.siteContactEmail, phone: h.siteContactPhone, isPrimary: true } });
      ids.push(p.id);
    }
    return { created: ids.length, skipped: hotelPropertyIds.length - ids.length, ids };
  });
}

/** Hotel page: the prospect linked to it (if any), for the "View prospect" / "Create prospect" button. */
export async function prospectForHotelProperty(hotelPropertyId: string): Promise<{ id: string; stage: ProspectStage } | null> {
  return db.prospect.findFirst({ where: { organisationId: ORG_ID, deletedAt: null, hotelPropertyId }, select: { id: true, stage: true } });
}
export async function prospectForHotelGroup(hotelGroupId: string): Promise<{ id: string; stage: ProspectStage } | null> {
  return db.prospect.findFirst({ where: { organisationId: ORG_ID, deletedAt: null, hotelGroupId, hotelPropertyId: null }, select: { id: true, stage: true } });
}

// ----- Convert / win --------------------------------------------------------

function propertyTypeFor(type: ProspectType): "HOTEL" | "OFFICE" | "COMMERCIAL" {
  if (type === "HOTEL" || type === "HOTEL_GROUP") return "HOTEL";
  if (type === "OFFICE_OR_PUBLIC_BUILDING") return "OFFICE";
  return "COMMERCIAL";
}

/**
 * "Convert to enquiry" (and "Booked a visit -> create enquiry"): a
 * commercial enquiry with source "Our outreach", linked back to the
 * prospect; the prospect's customer is used, or one is created from it (and
 * linked) when there isn't one yet. With a site-visit date the enquiry
 * starts in "Site visit booked".
 */
export async function convertProspectToEnquiry(prospectId: string, input: ConvertToEnquiryInput, actorId: string | null): Promise<{ enquiryId: string; customerId: string; createdCustomer: boolean; duplicate: boolean }> {
  const p = await db.prospect.findFirstOrThrow({
    where: { id: prospectId, organisationId: ORG_ID, deletedAt: null },
    select: { id: true, name: true, type: true, stage: true, town: true, postcode: true, customerId: true, estimatedAnnualValue: true, ownerId: true, hotelProperty: { select: { addressLine1: true, town: true, postcode: true } }, contacts: liveContacts },
  });
  // A double tap within a minute returns the enquiry the first one made.
  const recent = await db.enquiry.findFirst({ where: { prospectId, createdAt: { gte: new Date(Date.now() - 60_000) } }, select: { id: true, customerId: true } });
  if (recent?.customerId) return { enquiryId: recent.id, customerId: recent.customerId, createdCustomer: false, duplicate: true };

  const contact = (input.contactId ? p.contacts.find((c) => c.id === input.contactId) : null) ?? p.contacts[0] ?? null;
  const leadSourceId = await sourceIdForKind("OUTREACH");
  const stage = input.siteVisitDate ? "SITE_VISIT_BOOKED" : "NEW";
  const kanbanOrder = await db.enquiry.count({ where: { organisationId: ORG_ID, stage } });
  const addressText = p.hotelProperty ? [p.hotelProperty.addressLine1, p.hotelProperty.town].filter(Boolean).join(", ") : [p.name, p.town].filter(Boolean).join(", ");
  const enquiry = await db.enquiry.create({
    data: {
      organisationId: ORG_ID,
      name: contact?.name ?? p.name,
      company: p.name,
      phone: contact?.phone ?? "",
      email: contact?.email ?? "",
      addressText,
      postcode: p.hotelProperty?.postcode ?? p.postcode ?? "",
      propertyType: propertyTypeFor(p.type),
      sector: "COMMERCIAL",
      workTypes: [],
      description: input.description,
      preferredDate: input.siteVisitDate ? new Date(`${input.siteVisitDate}T09:00:00Z`) : null,
      stage,
      kanbanOrder,
      estimatedValue: p.estimatedAnnualValue,
      assignedToId: p.ownerId ?? actorId,
      leadSourceId,
      prospectId,
    },
    select: { id: true },
  });
  const linked = p.customerId ? await convertToExistingCustomer(enquiry.id, p.customerId) : await convertToNewCustomer(enquiry.id);
  await db.$transaction(async (tx) => {
    if (!p.customerId) await tx.prospect.update({ where: { id: prospectId }, data: { customerId: linked.customerId } });
    await tx.prospectActivity.create({
      data: { prospectId, kind: "NOTE", summary: `Enquiry created${input.siteVisitDate ? ` with a site visit on ${fmtShort(input.siteVisitDate)}` : ""}${p.customerId ? "" : " (and a customer record)"}`, createdById: actorId },
    });
  });
  return { enquiryId: enquiry.id, customerId: linked.customerId, createdCustomer: !p.customerId, duplicate: false };
}

/** Customers to link a won prospect to (commercial first, by name). */
export async function listCustomerOptionsForProspects(): Promise<Array<{ id: string; name: string; company: string | null }>> {
  return db.customer.findMany({ where: { organisationId: ORG_ID, deletedAt: null }, select: { id: true, name: true, company: true }, orderBy: [{ sector: "desc" }, { name: "asc" }], take: 2000 });
}
