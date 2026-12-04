import type { Prisma, Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import type { WorkEnquiry, WorkQuote } from "@/lib/work-source-math";

// Phase 4A -- loads enquiries with their quotes and jobs as the plain inputs
// the pure src/lib/work-source-math.ts aggregates. Shared by the partner
// pages (section 3) and the "Where work comes from" report (section 6).

export type LoadedWorkEnquiry = WorkEnquiry & { sector: Sector; leadSourceId: string | null; referralPartnerId: string | null };

export const workQuoteSelect = {
  id: true, status: true, total: true, deletedAt: true,
  job: { select: { status: true, price: true, deletedAt: true } },
  followUps: { where: { kind: "CALL", completedAt: { not: null }, deletedAt: null }, select: { id: true }, take: 1 },
} satisfies Prisma.QuoteSelect;

type QuoteRow = Prisma.QuoteGetPayload<{ select: typeof workQuoteSelect }>;

export function toWorkQuote(q: QuoteRow): WorkQuote {
  return {
    id: q.id,
    status: q.status,
    total: Number(q.total),
    deleted: q.deletedAt != null,
    lostReason: null, // Quote.lostReason arrives in section 4
    hadFollowUpCall: q.followUps.length > 0,
    job: q.job && !q.job.deletedAt ? { status: q.job.status, price: Number(q.job.price) } : null,
  };
}

export async function loadWorkEnquiries(where: Prisma.EnquiryWhereInput): Promise<LoadedWorkEnquiry[]> {
  const rows = await db.enquiry.findMany({
    where: { organisationId: ORG_ID, ...where },
    select: { id: true, createdAt: true, sector: true, leadSourceId: true, referralPartnerId: true, quotes: { select: workQuoteSelect } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((e) => ({
    id: e.id,
    createdAt: e.createdAt,
    sector: e.sector,
    leadSourceId: e.leadSourceId,
    referralPartnerId: e.referralPartnerId,
    sourceKey: e.leadSourceId,
    partnerKey: e.referralPartnerId,
    quotes: e.quotes.map(toWorkQuote),
  }));
}
