import type { Sector, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import type { ChaserStep } from "@/lib/chaser-math";
import { normaliseQuoteFollowUpSteps, type QuoteFollowUpStep } from "@/lib/quote-follow-up-math";

// Sector Phase 1, section 5 -- per-sector overrides of what used to be flat
// org-wide numbers (or, for invoice due days, a number hardcoded directly
// in completion.service.ts). A null field here means "fall back to the
// org-wide Organisation default" for warrantyMonths/reminderMonths, or
// "nothing to prefill" for quoteTerms/depositPercent, which have no
// org-wide equivalent. invoiceDueDays is never null -- see the schema
// comment on SectorDefaults.
export type SectorDefaultsRecord = {
  sector: Sector;
  quoteTerms: string | null;
  depositPercent: number | null;
  invoiceDueDays: number;
  warrantyMonths: number | null;
  reminderMonths: number | null;
  marketingRemindersEnabled: boolean;
  /** Phase 2A, section 5 -- off by default; the owner switches it on. */
  chasersEnabled: boolean;
  /** Null means "nothing configured yet" -- the chaser cron treats that the same as chasersEnabled: false. */
  chaserSteps: ChaserStep[] | null;
  /** Phase 4A, section 4 -- always three steps (defaults fill anything missing). */
  quoteFollowUpSteps: QuoteFollowUpStep[];
  /** Phase 4A, section 5 -- off by default; EnabledAt = when last switched on. */
  reviewRequestsEnabled: boolean;
  reviewRequestsEnabledAt: Date | null;
};

function toRecord(row: {
  sector: Sector;
  quoteTerms: string | null;
  depositPercent: unknown;
  invoiceDueDays: number;
  warrantyMonths: number | null;
  reminderMonths: number | null;
  marketingRemindersEnabled: boolean;
  chasersEnabled: boolean;
  chaserSteps: Prisma.JsonValue;
  quoteFollowUpSteps: Prisma.JsonValue;
  reviewRequestsEnabled: boolean;
  reviewRequestsEnabledAt: Date | null;
}): SectorDefaultsRecord {
  return {
    sector: row.sector,
    quoteTerms: row.quoteTerms,
    depositPercent: row.depositPercent == null ? null : Number(row.depositPercent),
    invoiceDueDays: row.invoiceDueDays,
    warrantyMonths: row.warrantyMonths,
    reminderMonths: row.reminderMonths,
    marketingRemindersEnabled: row.marketingRemindersEnabled,
    chasersEnabled: row.chasersEnabled,
    chaserSteps: Array.isArray(row.chaserSteps) ? (row.chaserSteps as unknown as ChaserStep[]) : null,
    quoteFollowUpSteps: normaliseQuoteFollowUpSteps(row.quoteFollowUpSteps),
    reviewRequestsEnabled: row.reviewRequestsEnabled,
    reviewRequestsEnabledAt: row.reviewRequestsEnabledAt,
  };
}

/** The literal values the section-5 migration seeds every org with -- used only as a last-resort fallback if a sector's row is somehow missing (it shouldn't be, post-migration), so a lookup never throws. */
function fallbackRecord(sector: Sector): SectorDefaultsRecord {
  return {
    sector, quoteTerms: null, depositPercent: null, invoiceDueDays: 14, warrantyMonths: null, reminderMonths: null,
    marketingRemindersEnabled: true, chasersEnabled: false, chaserSteps: null,
    quoteFollowUpSteps: normaliseQuoteFollowUpSteps(null),
    reviewRequestsEnabled: false, reviewRequestsEnabledAt: null,
  };
}

/** Both sectors' rows, keyed by sector -- what the Settings page and the quote builder's prefill both need. */
export async function getAllSectorDefaults(): Promise<Record<Sector, SectorDefaultsRecord>> {
  const rows = await db.sectorDefaults.findMany({ where: { organisationId: ORG_ID } });
  const domestic = rows.find((r) => r.sector === "DOMESTIC");
  const commercial = rows.find((r) => r.sector === "COMMERCIAL");
  return {
    DOMESTIC: domestic ? toRecord(domestic) : fallbackRecord("DOMESTIC"),
    COMMERCIAL: commercial ? toRecord(commercial) : fallbackRecord("COMMERCIAL"),
  };
}

/** One sector's row -- what completion.service.ts's finishJob needs for whichever sector the job it's completing belongs to. */
export async function getSectorDefault(sector: Sector): Promise<SectorDefaultsRecord> {
  const row = await db.sectorDefaults.findUnique({ where: { organisationId_sector: { organisationId: ORG_ID, sector } } });
  return row ? toRecord(row) : fallbackRecord(sector);
}

export type SectorDefaultsUpdateInput = {
  quoteTerms: string | null;
  depositPercent: number | null;
  invoiceDueDays: number;
  warrantyMonths: number | null;
  reminderMonths: number | null;
  marketingRemindersEnabled: boolean;
};

export async function updateSectorDefaults(sector: Sector, data: SectorDefaultsUpdateInput): Promise<SectorDefaultsRecord> {
  const row = await db.sectorDefaults.upsert({
    where: { organisationId_sector: { organisationId: ORG_ID, sector } },
    update: data,
    create: { organisationId: ORG_ID, sector, ...data },
  });
  return toRecord(row);
}

/** Phase 2A, section 5 -- a separate update path from updateSectorDefaults above, so the Settings -> Invoicing page's chaser card can't accidentally clobber the Settings -> Sector defaults page's own fields (or vice versa). */
export async function updateChaserSettings(sector: Sector, chasersEnabled: boolean, chaserSteps: ChaserStep[]): Promise<void> {
  await db.sectorDefaults.upsert({
    where: { organisationId_sector: { organisationId: ORG_ID, sector } },
    update: { chasersEnabled, chaserSteps: chaserSteps as unknown as Prisma.InputJsonValue },
    create: { organisationId: ORG_ID, sector, invoiceDueDays: 14, chasersEnabled, chaserSteps: chaserSteps as unknown as Prisma.InputJsonValue },
  });
}

/** Phase 4A, section 4 -- Settings -> Quote follow-ups; its own update path like updateChaserSettings. */
export async function updateQuoteFollowUpSteps(sector: Sector, steps: QuoteFollowUpStep[]): Promise<void> {
  const json = normaliseQuoteFollowUpSteps(steps) as unknown as Prisma.InputJsonValue;
  await db.sectorDefaults.upsert({
    where: { organisationId_sector: { organisationId: ORG_ID, sector } },
    update: { quoteFollowUpSteps: json },
    create: { organisationId: ORG_ID, sector, invoiceDueDays: 14, quoteFollowUpSteps: json },
  });
}
