import type { FollowUpKind, FollowUpSource, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { addDays, addWorkingDays, isWorkingDay, toIsoDate, type IsoDate } from "@/lib/crew-capacity";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { dueTodayList, groupFollowUps, telHref, type FollowUpBucket } from "@/lib/follow-up-math";
import { getCrewSettings } from "@/services/crew.service";

// Phase 4A, section 1 -- the shared follow-up (to-do) list. Grouping and
// ordering live in the pure src/lib/follow-up-math.ts; "+N working days"
// uses addWorkingDays from src/lib/crew-capacity.ts with the org's working
// pattern and bank holidays. Deliberately NOT sector-filtered: it is a
// personal to-do list, and a missed call because the top-bar switch was on
// "Commercial" would be worse than seeing everything.

export type FollowUpLink = { href: string; label: string };

export type FollowUpItem = {
  id: string;
  dueDate: IsoDate;
  kind: FollowUpKind;
  title: string;
  note: string | null;
  source: FollowUpSource;
  assignedToId: string | null;
  assignedToName: string | null;
  completedAt: Date | null;
  completedByName: string | null;
  outcome: string | null;
  snoozedFrom: IsoDate | null;
  createdAt: Date;
  customerId: string | null;
  enquiryId: string | null;
  quoteId: string | null;
  jobId: string | null;
  referralPartnerId: string | null;
  prospectId: string | null;
  /** The record it is about (quote > job > enquiry > partner > prospect > customer). */
  link: FollowUpLink | null;
  /** Who it is about, for the row's sub-line. */
  who: string | null;
  /** tel: href for tap-to-call, when a number is on file. */
  phoneHref: string | null;
  phone: string | null;
};

export type FollowUpFilters = {
  scope: "mine" | "everyone";
  kind?: FollowUpKind;
  source?: FollowUpSource;
};

export type FollowUpGroups = Record<FollowUpBucket, FollowUpItem[]>;

export type SnoozeOption = { label: string; date: IsoDate };

export type FollowUpInput = {
  dueDate: IsoDate;
  kind: FollowUpKind;
  title: string;
  note?: string | null;
  assignedToId?: string | null;
  customerId?: string | null;
  enquiryId?: string | null;
  quoteId?: string | null;
  jobId?: string | null;
  referralPartnerId?: string | null;
  prospectId?: string | null;
  source?: FollowUpSource;
};

export type FollowUpRecordRef = { customerId?: string; enquiryId?: string; quoteId?: string; jobId?: string; referralPartnerId?: string; prospectId?: string };

function dateOnly(d: IsoDate): Date {
  return new Date(`${d}T00:00:00.000Z`);
}

export function ukToday(): IsoDate {
  return dateToUkWallTime(new Date()).date;
}

const followUpSelect = {
  id: true, dueDate: true, kind: true, title: true, note: true, source: true, assignedToId: true, completedAt: true, completedById: true,
  outcome: true, snoozedFrom: true, createdAt: true, customerId: true, enquiryId: true, quoteId: true, jobId: true, referralPartnerId: true, prospectId: true,
  assignedTo: { select: { name: true } },
  customer: { select: { id: true, name: true, phone: true } },
  enquiry: { select: { id: true, name: true, phone: true } },
  quote: { select: { id: true, quoteNumber: true, customer: { select: { name: true, phone: true } } } },
  job: { select: { id: true, jobNumber: true, customer: { select: { name: true, phone: true } } } },
  referralPartner: { select: { id: true, name: true, company: true, phone: true } },
  // Phase 4B -- outreach calls ring the prospect's primary contact.
  prospect: { select: { id: true, name: true, contacts: { where: { deletedAt: null }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1, select: { name: true, phone: true } } } },
} satisfies Prisma.FollowUpSelect;

type Row = Prisma.FollowUpGetPayload<{ select: typeof followUpSelect }>;

function toItem(r: Row, names: Map<string, string>): FollowUpItem {
  let link: FollowUpLink | null = null;
  if (r.quote) link = { href: `/quotes/${r.quote.id}`, label: `Quote ${r.quote.quoteNumber}` };
  else if (r.job) link = { href: `/jobs/${r.job.id}`, label: `Job ${r.job.jobNumber}` };
  else if (r.enquiry) link = { href: `/enquiries/${r.enquiry.id}`, label: `Enquiry from ${r.enquiry.name}` };
  else if (r.referralPartner) link = { href: `/partners/${r.referralPartner.id}`, label: r.referralPartner.name };
  else if (r.prospect) link = { href: `/outreach/${r.prospect.id}`, label: r.prospect.name };
  else if (r.customer) link = { href: `/customers/${r.customer.id}`, label: r.customer.name };

  // The phone of whoever the follow-up is about: a partner task calls the
  // partner, everything else the customer (or the enquirer, before there is one).
  const prospectContact = r.prospect?.contacts[0] ?? null;
  const phone =
    (r.source === "OUTREACH" ? prospectContact?.phone : null) ??
    (r.source === "PARTNER" ? r.referralPartner?.phone : null) ??
    r.customer?.phone ?? r.quote?.customer.phone ?? r.job?.customer.phone ?? r.enquiry?.phone ?? r.referralPartner?.phone ?? prospectContact?.phone ?? null;
  const who =
    (r.source === "OUTREACH" && r.prospect ? (prospectContact ? `${prospectContact.name} (${r.prospect.name})` : r.prospect.name) : null) ??
    (r.source === "PARTNER" ? r.referralPartner?.name : null) ??
    r.customer?.name ?? r.quote?.customer.name ?? r.job?.customer.name ?? r.enquiry?.name ?? r.referralPartner?.name ?? r.prospect?.name ?? null;

  return {
    id: r.id,
    dueDate: toIsoDate(r.dueDate),
    kind: r.kind,
    title: r.title,
    note: r.note,
    source: r.source,
    assignedToId: r.assignedToId,
    assignedToName: r.assignedTo?.name ?? null,
    completedAt: r.completedAt,
    completedByName: r.completedById ? names.get(r.completedById) ?? null : null,
    outcome: r.outcome,
    snoozedFrom: r.snoozedFrom ? toIsoDate(r.snoozedFrom) : null,
    createdAt: r.createdAt,
    customerId: r.customerId,
    enquiryId: r.enquiryId,
    quoteId: r.quoteId,
    jobId: r.jobId,
    referralPartnerId: r.referralPartnerId,
    prospectId: r.prospectId,
    link,
    who,
    phone,
    phoneHref: telHref(phone),
  };
}

async function toItems(rows: Row[]): Promise<FollowUpItem[]> {
  const ids = Array.from(new Set(rows.map((r) => r.completedById).filter((x): x is string => !!x)));
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => toItem(r, names));
}

const openWhere = { organisationId: ORG_ID, deletedAt: null, completedAt: null } satisfies Prisma.FollowUpWhereInput;

/** The /follow-ups page: open ones in every group, plus those done in the last 30 days. */
export async function listFollowUps(filters: FollowUpFilters, userId: string): Promise<{ groups: FollowUpGroups; today: IsoDate }> {
  const today = ukToday();
  const doneSince = new Date(Date.now() - 30 * 86_400_000);
  const base: Prisma.FollowUpWhereInput = {
    organisationId: ORG_ID,
    deletedAt: null,
    ...(filters.scope === "mine" ? { assignedToId: userId } : {}),
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.source ? { source: filters.source } : {}),
  };
  const rows = await db.followUp.findMany({
    where: { ...base, OR: [{ completedAt: null }, { completedAt: { gte: doneSince } }] },
    select: followUpSelect,
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
    take: 1000,
  });
  return { groups: groupFollowUps(await toItems(rows), today, userId), today };
}

/** Open follow-ups linked to one record, earliest first (for record pages). */
export async function listOpenForRecord(ref: FollowUpRecordRef): Promise<FollowUpItem[]> {
  const or: Prisma.FollowUpWhereInput[] = [];
  if (ref.customerId) or.push({ customerId: ref.customerId });
  if (ref.enquiryId) or.push({ enquiryId: ref.enquiryId });
  if (ref.quoteId) or.push({ quoteId: ref.quoteId });
  if (ref.jobId) or.push({ jobId: ref.jobId });
  if (ref.referralPartnerId) or.push({ referralPartnerId: ref.referralPartnerId });
  if (ref.prospectId) or.push({ prospectId: ref.prospectId });
  if (or.length === 0) return [];
  const rows = await db.followUp.findMany({ where: { ...openWhere, OR: or }, select: followUpSelect, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] });
  return toItems(rows);
}

/** Dashboard card: overdue + today across everyone, the viewer's own first. */
export async function listDueToday(userId: string | null, limit = 8): Promise<{ items: FollowUpItem[]; total: number; mine: number; today: IsoDate }> {
  const today = ukToday();
  const rows = await db.followUp.findMany({ where: { ...openWhere, dueDate: { lte: dateOnly(today) } }, select: followUpSelect, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }], take: 500 });
  const sorted = dueTodayList(await toItems(rows), today, userId);
  return { items: sorted.slice(0, limit), total: sorted.length, mine: userId ? sorted.filter((i) => i.assignedToId === userId).length : 0, today };
}

/** My day: the user's own follow-ups due on that date (and, for today, anything overdue). */
export async function listMyDayFollowUps(userId: string, date: IsoDate): Promise<FollowUpItem[]> {
  const today = ukToday();
  const dueDate = date === today ? { lte: dateOnly(date) } : { equals: dateOnly(date) };
  const rows = await db.followUp.findMany({ where: { ...openWhere, assignedToId: userId, dueDate }, select: followUpSelect, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] });
  return toItems(rows);
}

/** Nav badge: the user's own open follow-ups that are overdue or due today. */
export async function countMyDueFollowUps(userId: string): Promise<number> {
  return db.followUp.count({ where: { ...openWhere, assignedToId: userId, dueDate: { lte: dateOnly(ukToday()) } } });
}

export async function getFollowUp(id: string): Promise<FollowUpItem | null> {
  const row = await db.followUp.findFirst({ where: { id, organisationId: ORG_ID, deletedAt: null }, select: followUpSelect });
  if (!row) return null;
  return (await toItems([row]))[0];
}

/** Fills in the customer from the linked enquiry/quote/job when not given, so a record's follow-ups also show on its customer. */
async function resolveCustomerId(input: FollowUpInput): Promise<string | null> {
  if (input.customerId) return input.customerId;
  if (input.quoteId) return (await db.quote.findUnique({ where: { id: input.quoteId }, select: { customerId: true } }))?.customerId ?? null;
  if (input.jobId) return (await db.job.findUnique({ where: { id: input.jobId }, select: { customerId: true } }))?.customerId ?? null;
  if (input.enquiryId) return (await db.enquiry.findUnique({ where: { id: input.enquiryId }, select: { customerId: true } }))?.customerId ?? null;
  return null;
}

export async function createFollowUp(input: FollowUpInput, actorId: string | null, client: Prisma.TransactionClient | typeof db = db): Promise<{ id: string }> {
  const customerId = await resolveCustomerId(input);
  return client.followUp.create({
    data: {
      organisationId: ORG_ID,
      dueDate: dateOnly(input.dueDate),
      kind: input.kind,
      title: input.title.trim(),
      note: input.note?.trim() || null,
      assignedToId: input.assignedToId || null,
      customerId,
      enquiryId: input.enquiryId || null,
      quoteId: input.quoteId || null,
      jobId: input.jobId || null,
      referralPartnerId: input.referralPartnerId || null,
      prospectId: input.prospectId || null,
      source: input.source ?? "MANUAL",
      createdById: actorId,
    },
    select: { id: true },
  });
}

export async function updateFollowUp(id: string, input: { dueDate: IsoDate; kind: FollowUpKind; title: string; note: string | null; assignedToId: string | null }): Promise<void> {
  await db.followUp.update({
    where: { id },
    data: { dueDate: dateOnly(input.dueDate), kind: input.kind, title: input.title.trim(), note: input.note?.trim() || null, assignedToId: input.assignedToId || null },
  });
}

export async function completeFollowUp(id: string, userId: string | null, outcome: string | null): Promise<void> {
  await db.followUp.update({ where: { id }, data: { completedAt: new Date(), completedById: userId, outcome: outcome?.trim() || null } });
}

export async function reopenFollowUp(id: string): Promise<void> {
  await db.followUp.update({ where: { id }, data: { completedAt: null, completedById: null } });
}

/** Moves the due date, remembering the original one the first time it is snoozed. */
export async function snoozeFollowUp(id: string, to: IsoDate): Promise<{ from: IsoDate; to: IsoDate }> {
  const row = await db.followUp.findUniqueOrThrow({ where: { id }, select: { dueDate: true, snoozedFrom: true } });
  await db.followUp.update({ where: { id }, data: { dueDate: dateOnly(to), snoozedFrom: row.snoozedFrom ?? row.dueDate } });
  return { from: toIsoDate(row.dueDate), to };
}

export async function deleteFollowUp(id: string): Promise<void> {
  await db.followUp.update({ where: { id }, data: { deletedAt: new Date() } });
}

/**
 * The snooze menu: "Tomorrow" (or the next working day when tomorrow isn't
 * one), "+3 working days", and "Next week" (Monday-ish: +5 working days).
 */
export async function getSnoozeOptions(): Promise<SnoozeOption[]> {
  const pattern = await getCrewSettings();
  const today = ukToday();
  const tomorrow = addDays(today, 1);
  const fmt = (d: IsoDate) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const nextWorking = addWorkingDays(today, 1, pattern);
  const three = addWorkingDays(today, 3, pattern);
  const opts: SnoozeOption[] = [
    isWorkingDay(tomorrow, pattern) ? { label: `Tomorrow (${fmt(tomorrow)})`, date: tomorrow } : { label: `Next working day (${fmt(nextWorking)})`, date: nextWorking },
    { label: `+3 working days (${fmt(three)})`, date: three },
  ];
  return opts;
}

/** A due date N working days from today (used by the quote chaser and partner prompts too). */
export async function workingDaysFromToday(n: number): Promise<IsoDate> {
  const pattern = await getCrewSettings();
  return addWorkingDays(ukToday(), n, pattern);
}

/** Staff who can be given a follow-up (active users, by name). */
export async function listAssignees(): Promise<Array<{ id: string; name: string }>> {
  return db.user.findMany({ where: { organisationId: ORG_ID, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
}
