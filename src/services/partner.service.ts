import type { PartnerActivityKind, PartnerStatus, PartnerTrade, Prisma, Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { isQuietPartner, quietPeriodLabel } from "@/lib/lead-source";
import { isSent, isWon, statsFor, type WorkStats } from "@/lib/work-source-math";
import { loadWorkEnquiries, type LoadedWorkEnquiry } from "@/services/work-source.service";
import { createFollowUp, ukToday } from "@/services/follow-up.service";
import { getPartnerQuietDays } from "@/services/lead-source.service";

// Phase 4A, section 3 -- referral partners: the trades and agents who send
// work. Their figures come from the enquiries linked to them, through the
// pure src/lib/work-source-math.ts (definitions there). Thank-you and
// gone-quiet prompts are FollowUps (source PARTNER) -- never automatic gifts
// or messages to anyone.

export type PartnerListItem = {
  id: string;
  name: string;
  company: string | null;
  trade: PartnerTrade;
  status: PartnerStatus;
  phone: string | null;
  email: string | null;
  area: string | null;
  stats: WorkStats;
};

export type PartnerOption = { id: string; name: string; company: string | null; trade: PartnerTrade; status: PartnerStatus };

export type PartnerReferral = {
  enquiryId: string;
  createdAt: Date;
  name: string;
  sector: Sector;
  stage: string;
  quotes: Array<{ id: string; quoteNumber: string; status: string; total: number; sent: boolean; won: boolean }>;
  jobs: Array<{ id: string; jobNumber: string; status: string; price: number }>;
};

export type PartnerActivityItem = { id: string; kind: PartnerActivityKind; note: string | null; userName: string | null; occurredAt: Date };

export type PartnerDetail = {
  id: string;
  name: string;
  company: string | null;
  trade: PartnerTrade;
  status: PartnerStatus;
  phone: string | null;
  email: string | null;
  area: string | null;
  notes: string | null;
  customer: { id: string; name: string } | null;
  createdAt: Date;
  stats: WorkStats;
  bySector: Record<Sector, WorkStats>;
  referrals: PartnerReferral[];
  activities: PartnerActivityItem[];
  /** Enquiries whose public-form tradesperson name matches this partner's name, not yet linked to anyone. */
  possibleMatches: Array<{ id: string; name: string; referrerName: string; createdAt: Date }>;
};

export type PartnerInput = {
  name: string;
  company: string | null;
  trade: PartnerTrade;
  phone: string | null;
  email: string | null;
  area: string | null;
  notes: string | null;
  status: PartnerStatus;
  customerId: string | null;
};

export type PartnerFilters = { q?: string; trade?: PartnerTrade; status?: PartnerStatus; area?: string };

const liveWhere = { organisationId: ORG_ID, deletedAt: null } satisfies Prisma.ReferralPartnerWhereInput;

function byPartner(enquiries: LoadedWorkEnquiry[]): Map<string, LoadedWorkEnquiry[]> {
  const m = new Map<string, LoadedWorkEnquiry[]>();
  for (const e of enquiries) {
    if (!e.referralPartnerId) continue;
    const list = m.get(e.referralPartnerId);
    if (list) list.push(e);
    else m.set(e.referralPartnerId, [e]);
  }
  return m;
}

export async function listPartners(filters: PartnerFilters = {}): Promise<PartnerListItem[]> {
  const q = filters.q?.trim();
  const rows = await db.referralPartner.findMany({
    where: {
      ...liveWhere,
      ...(filters.trade ? { trade: filters.trade } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.area ? { area: { contains: filters.area, mode: "insensitive" } } : {}),
      ...(q
        ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { company: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { email: { contains: q, mode: "insensitive" } }] }
        : {}),
    },
    select: { id: true, name: true, company: true, trade: true, status: true, phone: true, email: true, area: true },
    orderBy: { name: "asc" },
  });
  const enquiries = rows.length ? byPartner(await loadWorkEnquiries({ referralPartnerId: { in: rows.map((r) => r.id) } })) : new Map();
  return rows.map((r) => ({ ...r, stats: statsFor(enquiries.get(r.id) ?? []) }));
}

export async function listPartnerOptions(): Promise<PartnerOption[]> {
  return db.referralPartner.findMany({ where: liveWhere, select: { id: true, name: true, company: true, trade: true, status: true }, orderBy: { name: "asc" } });
}

export async function listPartnerAreas(): Promise<string[]> {
  const rows = await db.referralPartner.findMany({ where: { ...liveWhere, area: { not: null } }, select: { area: true }, distinct: ["area"], orderBy: { area: "asc" } });
  return rows.map((r) => r.area).filter((a): a is string => !!a);
}

export async function getPartner(id: string): Promise<PartnerDetail | null> {
  const p = await db.referralPartner.findFirst({
    where: { id, ...liveWhere },
    select: {
      id: true, name: true, company: true, trade: true, status: true, phone: true, email: true, area: true, notes: true, createdAt: true,
      customer: { select: { id: true, name: true } },
      activities: { where: { deletedAt: null }, select: { id: true, kind: true, note: true, userId: true, occurredAt: true }, orderBy: { occurredAt: "desc" }, take: 100 },
    },
  });
  if (!p) return null;
  const [work, referralRows, users, possible] = await Promise.all([
    loadWorkEnquiries({ referralPartnerId: id }),
    db.enquiry.findMany({
      where: { organisationId: ORG_ID, referralPartnerId: id },
      select: {
        id: true, createdAt: true, name: true, sector: true, stage: true,
        quotes: {
          select: { id: true, quoteNumber: true, status: true, total: true, deletedAt: true, job: { select: { id: true, jobNumber: true, status: true, price: true, deletedAt: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.user.findMany({ where: { id: { in: p.activities.map((a) => a.userId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
    db.enquiry.findMany({
      where: { organisationId: ORG_ID, referralPartnerId: null, referrerName: { contains: p.name.split(" ")[0], mode: "insensitive" } },
      select: { id: true, name: true, referrerName: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const referrals: PartnerReferral[] = referralRows.map((e) => {
    const quotes = e.quotes.filter((q) => !q.deletedAt);
    return {
      enquiryId: e.id,
      createdAt: e.createdAt,
      name: e.name,
      sector: e.sector,
      stage: e.stage,
      quotes: quotes.map((q) => {
        const wq = { id: q.id, status: q.status, total: Number(q.total), deleted: false, lostReason: null, hadFollowUpCall: false, job: q.job && !q.job.deletedAt ? { status: q.job.status, price: Number(q.job.price) } : null };
        return { id: q.id, quoteNumber: q.quoteNumber, status: q.status, total: Number(q.total), sent: isSent(wq), won: isWon(wq) };
      }),
      jobs: quotes.flatMap((q) => (q.job && !q.job.deletedAt ? [{ id: q.job.id, jobNumber: q.job.jobNumber, status: q.job.status, price: Number(q.job.price) }] : [])),
    };
  });
  return {
    id: p.id, name: p.name, company: p.company, trade: p.trade, status: p.status, phone: p.phone, email: p.email, area: p.area, notes: p.notes,
    customer: p.customer, createdAt: p.createdAt,
    stats: statsFor(work),
    bySector: { DOMESTIC: statsFor(work.filter((e) => e.sector === "DOMESTIC")), COMMERCIAL: statsFor(work.filter((e) => e.sector === "COMMERCIAL")) },
    referrals,
    activities: p.activities.map((a) => ({ id: a.id, kind: a.kind, note: a.note, userName: a.userId ? names.get(a.userId) ?? null : null, occurredAt: a.occurredAt })),
    possibleMatches: possible.filter((e): e is typeof e & { referrerName: string } => !!e.referrerName),
  };
}

export async function createPartner(input: PartnerInput): Promise<{ id: string }> {
  return db.referralPartner.create({ data: { organisationId: ORG_ID, ...input, name: input.name.trim() }, select: { id: true } });
}

export async function updatePartner(id: string, input: PartnerInput): Promise<void> {
  await db.referralPartner.update({ where: { id }, data: { ...input, name: input.name.trim() } });
}

export async function deletePartner(id: string): Promise<void> {
  await db.referralPartner.update({ where: { id }, data: { deletedAt: new Date() } });
}

export async function logPartnerActivity(partnerId: string, input: { kind: PartnerActivityKind; note: string | null }, userId: string | null): Promise<{ id: string }> {
  return db.partnerActivity.create({ data: { organisationId: ORG_ID, partnerId, kind: input.kind, note: input.note, userId }, select: { id: true } });
}

// ------------------------------------------------------------------ prompts

/**
 * Section 3.3 -- when a job from a partner-referred enquiry is completed:
 * one follow-up for the job's lead to thank the partner. Never duplicated
 * (one per job and partner, whatever its state), never a message itself.
 */
export async function createPartnerThankYou(jobId: string, actorId: string | null): Promise<{ created: boolean }> {
  const job = await db.job.findUnique({
    where: { id: jobId },
    select: {
      id: true, jobNumber: true, technicianId: true, customerId: true,
      customer: { select: { name: true } },
      quote: { select: { enquiry: { select: { referralPartner: { select: { id: true, name: true, deletedAt: true } } } } } },
    },
  });
  const partner = job?.quote?.enquiry?.referralPartner;
  if (!job || !partner || partner.deletedAt) return { created: false };
  const existing = await db.followUp.count({ where: { organisationId: ORG_ID, source: "PARTNER", jobId: job.id, referralPartnerId: partner.id } });
  if (existing > 0) return { created: false };
  await createFollowUp(
    {
      dueDate: ukToday(),
      kind: "CALL",
      title: `Thank ${partner.name} for referring ${job.customer.name} (job ${job.jobNumber})`,
      assignedToId: job.technicianId,
      customerId: job.customerId,
      jobId: job.id,
      referralPartnerId: partner.id,
      source: "PARTNER",
    },
    actorId
  );
  return { created: true };
}

/** Latest referral date per partner (enquiry createdAt). */
async function lastReferralDates(partnerIds: string[]): Promise<Map<string, Date>> {
  if (!partnerIds.length) return new Map();
  const rows = await db.enquiry.groupBy({ by: ["referralPartnerId"], where: { organisationId: ORG_ID, referralPartnerId: { in: partnerIds } }, _max: { createdAt: true } });
  return new Map(rows.filter((r) => r.referralPartnerId && r._max.createdAt).map((r) => [r.referralPartnerId as string, r._max.createdAt as Date]));
}

export async function listQuietPartners(now = new Date()): Promise<Array<{ id: string; name: string; lastReferralAt: Date | null }>> {
  const days = await getPartnerQuietDays();
  const partners = await db.referralPartner.findMany({ where: { ...liveWhere, status: "ACTIVE" }, select: { id: true, name: true, status: true, createdAt: true } });
  const last = await lastReferralDates(partners.map((p) => p.id));
  return partners
    .map((p) => ({ ...p, lastReferralAt: last.get(p.id) ?? null }))
    .filter((p) => isQuietPartner(p, now, days))
    .map((p) => ({ id: p.id, name: p.name, lastReferralAt: p.lastReferralAt }));
}

/**
 * Section 3.4 -- one open "catch up" follow-up per quiet ACTIVE partner.
 * A catch-up is a PARTNER follow-up with no job. Skipped when one is open,
 * or one was created within the quiet period (so finishing a catch-up
 * doesn't spawn a new one the next morning). Safe to run any number of
 * times a day (daily cron and the Partners page both call it).
 */
export async function runQuietPartnerCheck(now = new Date()): Promise<{ created: number; quiet: number }> {
  const days = await getPartnerQuietDays();
  const quiet = await listQuietPartners(now);
  if (!quiet.length) return { created: 0, quiet: 0 };
  const since = new Date(now.getTime() - days * 86_400_000);
  const recent = await db.followUp.findMany({
    where: {
      organisationId: ORG_ID, source: "PARTNER", jobId: null, deletedAt: null, referralPartnerId: { in: quiet.map((p) => p.id) },
      OR: [{ completedAt: null }, { createdAt: { gte: since } }],
    },
    select: { referralPartnerId: true },
  });
  const skip = new Set(recent.map((r) => r.referralPartnerId));
  const owner = await db.user.findFirst({ where: { organisationId: ORG_ID, active: true, roles: { has: "ADMIN" } }, select: { id: true }, orderBy: { createdAt: "asc" } });
  let created = 0;
  for (const p of quiet) {
    if (skip.has(p.id)) continue;
    await createFollowUp(
      {
        dueDate: ukToday(),
        kind: "CALL",
        title: `Catch up with ${p.name} -- no referrals for ${quietPeriodLabel(days)}`,
        assignedToId: owner?.id ?? null,
        referralPartnerId: p.id,
        source: "PARTNER",
      },
      null
    );
    created++;
  }
  return { created, quiet: quiet.length };
}

export type TopPartner = { id: string; name: string; trade: PartnerTrade; stats: WorkStats };

/** Section 3.5 -- top partners by completed value, for enquiries in the last `months` months. */
export async function getTopPartners(months = 12, limit = 5, sector?: Sector): Promise<{ top: TopPartner[]; quietCount: number }> {
  const since = new Date();
  since.setMonth(since.getMonth() - months);
  const [work, partners, quiet] = await Promise.all([
    loadWorkEnquiries({ referralPartnerId: { not: null }, createdAt: { gte: since }, ...(sector ? { sector } : {}) }),
    db.referralPartner.findMany({ where: liveWhere, select: { id: true, name: true, trade: true } }),
    listQuietPartners(),
  ]);
  const grouped = byPartner(work);
  const top = partners
    .map((p) => ({ ...p, stats: statsFor(grouped.get(p.id) ?? []) }))
    .filter((p) => p.stats.enquiries > 0)
    .sort((a, b) => b.stats.completedValue - a.stats.completedValue || b.stats.approvedValue - a.stats.approvedValue || b.stats.enquiries - a.stats.enquiries)
    .slice(0, limit);
  return { top, quietCount: quiet.length };
}
