-- Phase 4B, section 4 -- tender due dates on enquiries.
-- Additive only: five new Enquiry columns (isTender defaults to false, so
-- every existing enquiry is simply "not a tender"; the rest are nullable),
-- one index for the open-tenders queries, and a new FollowUpSource value for
-- the "Prepare tender" reminder. ADD VALUE is safe inside a transaction on
-- Postgres 12+ because nothing in this migration uses the new value.

-- AlterEnum
ALTER TYPE "FollowUpSource" ADD VALUE 'TENDER';

-- AlterTable
ALTER TABLE "Enquiry" ADD COLUMN     "isTender" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tenderDueAt" TIMESTAMP(3),
ADD COLUMN     "tenderPortal" TEXT,
ADD COLUMN     "tenderReference" TEXT,
ADD COLUMN     "tenderSubmittedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Enquiry_organisationId_isTender_tenderSubmittedAt_idx" ON "Enquiry"("organisationId", "isTender", "tenderSubmittedAt");

