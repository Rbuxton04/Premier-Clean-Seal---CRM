-- Phase 2A, section 4: CIS (Construction Industry Scheme). Purely additive,
-- no backfill -- every existing invoice/customer simply starts with
-- cisApplies=false / cisContractor=false, exactly today's (no-CIS) state,
-- and every new Organisation CIS/business field starts null, entered by
-- the owner himself in Settings. Matches an offline schema-to-schema
-- prisma migrate diff byte-for-byte.

-- CreateEnum
CREATE TYPE "CisStatus" AS ENUM ('NOT_REGISTERED', 'STANDARD', 'GROSS');

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "cisStatus" "CisStatus",
ADD COLUMN     "companyNumber" TEXT,
ADD COLUMN     "legalName" TEXT,
ADD COLUMN     "registeredOffice" TEXT,
ADD COLUMN     "reverseChargeWording" TEXT,
ADD COLUMN     "utr" TEXT;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "cisContractor" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "amountDueAfterCis" DECIMAL(12,2),
ADD COLUMN     "cisApplies" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cisDeductionExpected" DECIMAL(12,2),
ADD COLUMN     "cisLabourTotal" DECIMAL(12,2),
ADD COLUMN     "cisMaterialsTotal" DECIMAL(12,2),
ADD COLUMN     "cisRatePercent" DECIMAL(5,2),
ADD COLUMN     "reverseCharge" BOOLEAN NOT NULL DEFAULT false;
