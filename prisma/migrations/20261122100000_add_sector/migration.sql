-- Sector Phase 1: domestic vs commercial, on every Customer/Enquiry/Quote/
-- Job/Invoice. Each table gets its column added NULLABLE first, backfilled
-- from existing data, then set NOT NULL -- never a bare NOT NULL add on a
-- table that already has rows. No DEFAULT on any of them, by design: every
-- future INSERT must decide the value explicitly (see the schema comment
-- on Sector and src/lib/sector.ts's mapPropertyTypeToSector, which this
-- backfill mirrors by hand since it's SQL, not application code).
--
-- Backfill order matters and is NOT alphabetical: Enquiry's fallback reads
-- Customer.sector, Job's reads Customer.sector, Quote's reads Job.sector
-- and Enquiry.sector, and Invoice's reads Job.sector -- so each table is
-- fully added+backfilled+NOT-NULLed before the next one that depends on it
-- starts. Customer -> Enquiry -> Job -> Quote -> Invoice.

-- CreateEnum
CREATE TYPE "Sector" AS ENUM ('DOMESTIC', 'COMMERCIAL');

-- ---------------------------------------------------------------------------
-- Customer -- the base case: no other sector column to read yet.
-- COMMERCIAL if linked to a HotelProperty, or any non-deleted property is a
-- commercial type, or any of their enquiries is a commercial type; else
-- DOMESTIC.
-- ---------------------------------------------------------------------------

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN "sector" "Sector";

UPDATE "Customer" c
SET "sector" = CASE
  WHEN EXISTS (SELECT 1 FROM "HotelProperty" hp WHERE hp."customerId" = c.id)
    THEN 'COMMERCIAL'
  WHEN EXISTS (
    SELECT 1 FROM "Property" p
    WHERE p."customerId" = c.id AND p."deletedAt" IS NULL
      AND p."propertyType" IN ('COMMERCIAL', 'HOTEL', 'OFFICE', 'HOSPITAL')
  ) THEN 'COMMERCIAL'
  WHEN EXISTS (
    SELECT 1 FROM "Enquiry" e
    WHERE e."customerId" = c.id
      AND e."propertyType" IN ('COMMERCIAL', 'HOTEL', 'OFFICE', 'HOSPITAL')
  ) THEN 'COMMERCIAL'
  ELSE 'DOMESTIC'
END::"Sector";

ALTER TABLE "Customer" ALTER COLUMN "sector" SET NOT NULL;
CREATE INDEX "Customer_organisationId_sector_idx" ON "Customer"("organisationId", "sector");

-- ---------------------------------------------------------------------------
-- Enquiry -- from its own propertyType; OTHER falls back to the linked
-- customer's (now-backfilled) sector, or DOMESTIC if there's no customer.
-- ---------------------------------------------------------------------------

-- AlterTable
ALTER TABLE "Enquiry" ADD COLUMN "sector" "Sector";

UPDATE "Enquiry" e
SET "sector" = CASE
  WHEN e."propertyType" = 'RESIDENTIAL' THEN 'DOMESTIC'
  WHEN e."propertyType" = 'OTHER' THEN COALESCE(
    (SELECT c."sector" FROM "Customer" c WHERE c.id = e."customerId"),
    'DOMESTIC'
  )
  ELSE 'COMMERCIAL' -- COMMERCIAL, HOTEL, OFFICE, HOSPITAL
END::"Sector";

ALTER TABLE "Enquiry" ALTER COLUMN "sector" SET NOT NULL;
CREATE INDEX "Enquiry_organisationId_sector_idx" ON "Enquiry"("organisationId", "sector");

-- ---------------------------------------------------------------------------
-- Job -- COMMERCIAL if it has any RoomVisit; otherwise its property's type
-- (same mapping as Enquiry, OTHER falling back to the customer's sector);
-- otherwise the customer's sector directly (no property at all).
-- ---------------------------------------------------------------------------

-- AlterTable
ALTER TABLE "Job" ADD COLUMN "sector" "Sector";

UPDATE "Job" j
SET "sector" = CASE
  WHEN EXISTS (SELECT 1 FROM "RoomVisit" rv WHERE rv."jobId" = j.id) THEN 'COMMERCIAL'
  WHEN j."propertyId" IS NOT NULL THEN (
    SELECT CASE
      WHEN p."propertyType" = 'RESIDENTIAL' THEN 'DOMESTIC'
      WHEN p."propertyType" = 'OTHER' THEN COALESCE(
        (SELECT c."sector" FROM "Customer" c WHERE c.id = j."customerId"),
        'DOMESTIC'
      )
      ELSE 'COMMERCIAL'
    END::"Sector"
    FROM "Property" p WHERE p.id = j."propertyId"
  )
  ELSE (SELECT c."sector" FROM "Customer" c WHERE c.id = j."customerId")
END;

ALTER TABLE "Job" ALTER COLUMN "sector" SET NOT NULL;
CREATE INDEX "Job_organisationId_sector_idx" ON "Job"("organisationId", "sector");

-- ---------------------------------------------------------------------------
-- Quote -- its job's sector if one exists, else its enquiry's, else the
-- customer's (customerId is never null on Quote, so this always resolves).
-- ---------------------------------------------------------------------------

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN "sector" "Sector";

UPDATE "Quote" q
SET "sector" = COALESCE(
  (SELECT j."sector" FROM "Job" j WHERE j."quoteId" = q.id),
  (SELECT e."sector" FROM "Enquiry" e WHERE e.id = q."enquiryId"),
  (SELECT c."sector" FROM "Customer" c WHERE c.id = q."customerId")
);

ALTER TABLE "Quote" ALTER COLUMN "sector" SET NOT NULL;
CREATE INDEX "Quote_organisationId_sector_idx" ON "Quote"("organisationId", "sector");

-- ---------------------------------------------------------------------------
-- Invoice -- its job's sector if one exists, else the customer's. No
-- (organisationId, sector) index -- Invoice has no organisationId column
-- (see the schema comment); tenancy is scoped through the customer
-- relation instead.
-- ---------------------------------------------------------------------------

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN "sector" "Sector";

UPDATE "Invoice" i
SET "sector" = COALESCE(
  (SELECT j."sector" FROM "Job" j WHERE j.id = i."jobId"),
  (SELECT c."sector" FROM "Customer" c WHERE c.id = i."customerId")
);

ALTER TABLE "Invoice" ALTER COLUMN "sector" SET NOT NULL;
