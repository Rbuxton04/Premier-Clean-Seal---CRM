-- Sector Phase 1, section 5: SectorDefaults -- one row per sector per org,
-- seeded with values that preserve today's behaviour exactly (14-day
-- invoice terms, no sector-specific warranty/reminder override, no quote
-- terms/deposit prefill, marketing reminders on). Nothing that already
-- exists changes until someone edits a row via Settings.

-- CreateTable
CREATE TABLE "SectorDefaults" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "sector" "Sector" NOT NULL,
    "quoteTerms" TEXT,
    "depositPercent" DECIMAL(5,2),
    "invoiceDueDays" INTEGER NOT NULL,
    "warrantyMonths" INTEGER,
    "reminderMonths" INTEGER,
    "marketingRemindersEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SectorDefaults_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SectorDefaults_organisationId_sector_key" ON "SectorDefaults"("organisationId", "sector");

-- AddForeignKey
ALTER TABLE "SectorDefaults" ADD CONSTRAINT "SectorDefaults_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Seed one DOMESTIC and one COMMERCIAL row per existing org, both set to
-- today's flat/implicit behaviour (14-day invoice terms; null
-- warranty/reminder months so finishJob falls back to the org-wide
-- default; null terms/deposit so nothing is prefilled on a new quote).
INSERT INTO "SectorDefaults" ("id", "organisationId", "sector", "invoiceDueDays", "warrantyMonths", "reminderMonths", "marketingRemindersEnabled", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || o."id" || 'DOMESTIC'), o."id", 'DOMESTIC', 14, NULL, NULL, true, CURRENT_TIMESTAMP
FROM "Organisation" o;

INSERT INTO "SectorDefaults" ("id", "organisationId", "sector", "invoiceDueDays", "warrantyMonths", "reminderMonths", "marketingRemindersEnabled", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || o."id" || 'COMMERCIAL'), o."id", 'COMMERCIAL', 14, NULL, NULL, true, CURRENT_TIMESTAMP
FROM "Organisation" o;
