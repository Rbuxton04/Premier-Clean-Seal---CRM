import type { LeadSourceKind, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { pickSourceForKind, type LeadSourceKind as PureKind } from "@/lib/lead-source";

// Phase 4A, section 2 -- lead sources: the owner's own list (Settings ->
// Lead sources), each with a fixed kind that drives the reports and the
// partner / customer pickers. Sources are never deleted, only deactivated,
// so old enquiries keep theirs.

export type LeadSourceItem = { id: string; name: string; kind: LeadSourceKind; active: boolean; sortOrder: number; enquiryCount: number };
export type LeadSourceOption = { id: string; name: string; kind: LeadSourceKind; active: boolean; sortOrder: number };

export async function listLeadSources(): Promise<LeadSourceItem[]> {
  const rows = await db.leadSource.findMany({
    where: { organisationId: ORG_ID },
    select: { id: true, name: true, kind: true, active: true, sortOrder: true, _count: { select: { enquiries: true } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, active: r.active, sortOrder: r.sortOrder, enquiryCount: r._count.enquiries }));
}

/** For pickers: every source (inactive ones too, so a record's current source still shows), active first by sort order. */
export async function listLeadSourceOptions(): Promise<LeadSourceOption[]> {
  return db.leadSource.findMany({
    where: { organisationId: ORG_ID },
    select: { id: true, name: true, kind: true, active: true, sortOrder: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function getLeadSource(id: string): Promise<LeadSourceOption | null> {
  return db.leadSource.findFirst({ where: { id, organisationId: ORG_ID }, select: { id: true, name: true, kind: true, active: true, sortOrder: true } });
}

/** The active source of a kind with the lowest sort order -- e.g. "Website form" for a public enquiry. */
export async function sourceIdForKind(kind: PureKind, client: Prisma.TransactionClient | typeof db = db): Promise<string | null> {
  const sources = await client.leadSource.findMany({ where: { organisationId: ORG_ID, kind }, select: { id: true, kind: true, active: true, sortOrder: true } });
  return pickSourceForKind(sources, kind)?.id ?? null;
}

export async function createLeadSource(input: { name: string; kind: LeadSourceKind }): Promise<{ id: string }> {
  const max = await db.leadSource.aggregate({ where: { organisationId: ORG_ID }, _max: { sortOrder: true } });
  return db.leadSource.create({ data: { organisationId: ORG_ID, name: input.name.trim(), kind: input.kind, sortOrder: (max._max.sortOrder ?? 0) + 10 }, select: { id: true } });
}

export async function updateLeadSource(id: string, input: { name: string; kind: LeadSourceKind; active: boolean }): Promise<void> {
  await db.leadSource.update({ where: { id }, data: { name: input.name.trim(), kind: input.kind, active: input.active } });
}

/** Moves a source one place up or down by swapping sort orders, then renumbers in tens. */
export async function moveLeadSource(id: string, direction: "up" | "down"): Promise<void> {
  const all = await db.leadSource.findMany({ where: { organisationId: ORG_ID }, select: { id: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const i = all.findIndex((s) => s.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= all.length) return;
  [all[i], all[j]] = [all[j], all[i]];
  await db.$transaction(all.map((s, n) => db.leadSource.update({ where: { id: s.id }, data: { sortOrder: (n + 1) * 10 } })));
}

export async function getPartnerQuietDays(): Promise<number> {
  const org = await db.organisation.findUniqueOrThrow({ where: { id: ORG_ID }, select: { partnerQuietDays: true } });
  return org.partnerQuietDays;
}

export async function setPartnerQuietDays(days: number): Promise<void> {
  await db.organisation.update({ where: { id: ORG_ID }, data: { partnerQuietDays: days } });
}

/** First-touch: give the customer this source when they don't have one yet. Never overwrites. */
export async function setCustomerFirstTouch(customerId: string, leadSourceId: string | null, client: Prisma.TransactionClient | typeof db = db): Promise<void> {
  if (!leadSourceId) return;
  await client.customer.updateMany({ where: { id: customerId, leadSourceId: null }, data: { leadSourceId } });
}
