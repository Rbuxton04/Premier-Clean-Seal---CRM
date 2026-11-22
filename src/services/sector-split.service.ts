import type { Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import {
  resolveSectorSplitPeriod,
  buildFigures,
  type SectorSplitPreset,
  type SectorSplitReport,
  type RawSectorData,
} from "@/lib/sector-split-math";

export type { SectorSplitPreset, SectorSplitPeriod, SectorSplitFigures, SectorSplitReport } from "@/lib/sector-split-math";
export { resolveSectorSplitPeriod };

// Sector Phase 1, section 3 -- the Dashboard's "Domestic vs commercial"
// card. Always shown regardless of the top-bar switch (its whole job is
// the comparison), with its own period picker (src/lib/sector-split-math.ts),
// reusing the brief's exact four presets rather than finance.service.ts's
// (month/quarter/year/custom, which don't match). Every figure lives in
// ONE function (getSectorSplitReport) with an explicit return type, per
// the brief -- this file is just that function's DB-touching half; see
// sector-split-math.ts for the pure maths half and its own test script.

async function loadRawSectorData(sector: Sector, from: Date, to: Date): Promise<RawSectorData> {
  const [completedJobsRaw, materialsAgg, quotesInPeriod, lifetimeJobs] = await Promise.all([
    db.job.findMany({
      where: { organisationId: ORG_ID, deletedAt: null, status: "COMPLETED", sector, actualEnd: { gte: from, lte: to } },
      select: { id: true, customerId: true, price: true },
    }),
    db.materialUsage.aggregate({
      _sum: { cost: true },
      where: { job: { organisationId: ORG_ID, deletedAt: null, status: "COMPLETED", sector, actualEnd: { gte: from, lte: to } } },
    }),
    db.quote.findMany({
      where: { organisationId: ORG_ID, deletedAt: null, sector, createdAt: { gte: from, lte: to }, status: { not: "DRAFT" } },
      select: { status: true },
    }),
    // Lifetime (no date bound) -- backs repeatCustomerPct's "ever had more than one" check.
    db.job.findMany({
      where: { organisationId: ORG_ID, deletedAt: null, status: "COMPLETED", sector },
      select: { customerId: true },
    }),
  ]);

  const lifetimeCustomerJobCounts = new Map<string, number>();
  for (const j of lifetimeJobs) lifetimeCustomerJobCounts.set(j.customerId, (lifetimeCustomerJobCounts.get(j.customerId) ?? 0) + 1);

  return {
    completedJobs: completedJobsRaw.map((j) => ({ customerId: j.customerId, price: Number(j.price) })),
    materialsCost: Number(materialsAgg._sum.cost ?? 0),
    quotesSent: quotesInPeriod.length,
    quotesWon: quotesInPeriod.filter((q) => q.status === "APPROVED").length,
    lifetimeCustomerJobCounts,
  };
}

export async function getSectorSplitReport(preset: SectorSplitPreset): Promise<SectorSplitReport> {
  const period = resolveSectorSplitPeriod(preset);

  const [domesticRaw, commercialRaw, domesticRevenueAgg, commercialRevenueAgg] = await Promise.all([
    loadRawSectorData("DOMESTIC", period.from, period.to),
    loadRawSectorData("COMMERCIAL", period.from, period.to),
    // Same definition as the Dashboard's own revenue KPIs: sum of PAID
    // Invoice.amount in the period, by paidAt -- not the same as completed-
    // job price above (an invoice can be paid in a different period to when
    // its job completed).
    db.invoice.aggregate({ _sum: { amount: true }, where: { deletedAt: null, customer: { organisationId: ORG_ID }, sector: "DOMESTIC", paidAt: { gte: period.from, lte: period.to } } }),
    db.invoice.aggregate({ _sum: { amount: true }, where: { deletedAt: null, customer: { organisationId: ORG_ID }, sector: "COMMERCIAL", paidAt: { gte: period.from, lte: period.to } } }),
  ]);

  const domesticRevenue = Number(domesticRevenueAgg._sum.amount ?? 0);
  const commercialRevenue = Number(commercialRevenueAgg._sum.amount ?? 0);
  const totalRevenue = domesticRevenue + commercialRevenue;
  const totalJobs = domesticRaw.completedJobs.length + commercialRaw.completedJobs.length;

  return {
    period,
    domestic: buildFigures(domesticRaw, totalRevenue, totalJobs, domesticRevenue),
    commercial: buildFigures(commercialRaw, totalRevenue, totalJobs, commercialRevenue),
  };
}
