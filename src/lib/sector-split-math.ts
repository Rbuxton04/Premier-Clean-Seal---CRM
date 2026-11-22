// Sector Phase 1, section 3 -- the pure maths behind the Dashboard's
// "Domestic vs commercial" card, kept separate from sector-split.service.ts
// (which does the actual DB queries) for exactly the same reason
// validators/takeoff.ts holds calculateMaterialTubes rather than a
// service file: no imports, no DB, so it's unit-testable on its own (see
// scripts/check-sector-split.mjs) and safe for a bare `node` run.

export type SectorSplitPreset = "month" | "last3months" | "last12months" | "ytd";
export type SectorSplitPeriod = { preset: SectorSplitPreset; from: Date; to: Date; label: string };

/** Calendar-month-aligned windows, same "start of N months ago" convention as analytics.service.ts's startOfMonthsAgo -- `to` is always "now", not a month boundary, since these are rolling/year-to-date windows, not monthly buckets. */
export function resolveSectorSplitPeriod(preset: SectorSplitPreset, now: Date = new Date()): SectorSplitPeriod {
  if (preset === "last3months") {
    return { preset, from: new Date(now.getFullYear(), now.getMonth() - 2, 1), to: now, label: "Last 3 months" };
  }
  if (preset === "last12months") {
    return { preset, from: new Date(now.getFullYear(), now.getMonth() - 11, 1), to: now, label: "Last 12 months" };
  }
  if (preset === "ytd") {
    return { preset, from: new Date(now.getFullYear(), 0, 1), to: now, label: "Year to date" };
  }
  return { preset: "month", from: new Date(now.getFullYear(), now.getMonth(), 1), to: now, label: "This month" };
}

export type SectorSplitFigures = {
  /** Sum of paid Invoice.amount in the period -- the exact same definition as the Dashboard's own "Revenue this month"/"Revenue this year" KPIs (db.invoice.aggregate on paidAt), just sector-scoped and period-scoped to whatever this card's picker is set to. */
  revenue: number;
  completedJobs: number;
  /** Unlike the flat (never period-scoped) "Average job value" KPI on the main Dashboard, this one IS scoped to the picked period -- this whole card is period-based, so its own average should move with the picker. */
  avgJobValue: number;
  /** A quote whose status ever left DRAFT (i.e. it was actually sent), created within the period. */
  quotesSent: number;
  quotesWon: number;
  winRatePct: number;
  /** Among customers with a completed job (this sector) IN this period, the % who have more than one completed job (same sector) ever -- lifetime repeat status, but only counted among customers active in the period, so the figure still moves with the picker. */
  repeatCustomerPct: number;
  /** Recorded MaterialUsage.cost summed across every completed job in the period -- the full recorded cost, not just one material per job (unlike analytics.service.ts's mostProfitableServices, which only samples the first). */
  materialsCost: number;
  /** job price minus materialsCost. Labelled "Materials only" wherever shown -- labour isn't recorded anywhere in the system yet (a later phase's man-days work), so this is never a true net margin. The seam: whenever a labour-cost figure exists, subtract it here too. */
  grossMarginAfterMaterials: number;
  grossMarginPct: number | null;
  revenueSharePct: number;
  jobsSharePct: number;
};

export type SectorSplitReport = {
  period: SectorSplitPeriod;
  domestic: SectorSplitFigures;
  commercial: SectorSplitFigures;
};

export type RawSectorData = {
  completedJobs: Array<{ customerId: string; price: number }>;
  materialsCost: number;
  quotesSent: number;
  quotesWon: number;
  lifetimeCustomerJobCounts: Map<string, number>;
};

export function buildFigures(raw: RawSectorData, totalRevenueAcrossBothSectors: number, totalJobsAcrossBothSectors: number, revenue: number): SectorSplitFigures {
  const completedJobs = raw.completedJobs.length;
  const totalPrice = raw.completedJobs.reduce((sum, j) => sum + j.price, 0);
  const avgJobValue = completedJobs > 0 ? totalPrice / completedJobs : 0;

  const activeCustomerIds = new Set(raw.completedJobs.map((j) => j.customerId));
  const repeatCount = Array.from(activeCustomerIds).filter((id) => (raw.lifetimeCustomerJobCounts.get(id) ?? 0) > 1).length;
  const repeatCustomerPct = activeCustomerIds.size > 0 ? Math.round((repeatCount / activeCustomerIds.size) * 100) : 0;

  const grossMarginAfterMaterials = +(totalPrice - raw.materialsCost).toFixed(2);
  const grossMarginPct = totalPrice > 0 ? Math.round((grossMarginAfterMaterials / totalPrice) * 100) : null;

  return {
    revenue,
    completedJobs,
    avgJobValue: +avgJobValue.toFixed(2),
    quotesSent: raw.quotesSent,
    quotesWon: raw.quotesWon,
    winRatePct: raw.quotesSent > 0 ? Math.round((raw.quotesWon / raw.quotesSent) * 100) : 0,
    repeatCustomerPct,
    materialsCost: +raw.materialsCost.toFixed(2),
    grossMarginAfterMaterials,
    grossMarginPct,
    revenueSharePct: totalRevenueAcrossBothSectors > 0 ? Math.round((revenue / totalRevenueAcrossBothSectors) * 100) : 0,
    jobsSharePct: totalJobsAcrossBothSectors > 0 ? Math.round((completedJobs / totalJobsAcrossBothSectors) * 100) : 0,
  };
}
