-- Phase 4A, section 1: FollowUp -- the shared to-do list (calls, emails,
-- visits) that quote chasers, referral partner prompts and Phase 4B outreach
-- all add to. Additive only: two new enums and one new table, no backfill.

-- CreateEnum
CREATE TYPE "FollowUpKind" AS ENUM ('CALL', 'EMAIL', 'VISIT', 'OTHER');

-- CreateEnum
CREATE TYPE "FollowUpSource" AS ENUM ('MANUAL', 'QUOTE_CHASE', 'PARTNER', 'OUTREACH');

-- CreateTable
CREATE TABLE "FollowUp" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "kind" "FollowUpKind" NOT NULL DEFAULT 'CALL',
    "title" TEXT NOT NULL,
    "note" TEXT,
    "customerId" TEXT,
    "enquiryId" TEXT,
    "quoteId" TEXT,
    "jobId" TEXT,
    "assignedToId" TEXT,
    "source" "FollowUpSource" NOT NULL DEFAULT 'MANUAL',
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "outcome" TEXT,
    "snoozedFrom" DATE,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FollowUp_organisationId_completedAt_dueDate_idx" ON "FollowUp"("organisationId", "completedAt", "dueDate");

-- CreateIndex
CREATE INDEX "FollowUp_assignedToId_dueDate_idx" ON "FollowUp"("assignedToId", "dueDate");

-- CreateIndex
CREATE INDEX "FollowUp_customerId_idx" ON "FollowUp"("customerId");

-- CreateIndex
CREATE INDEX "FollowUp_enquiryId_idx" ON "FollowUp"("enquiryId");

-- CreateIndex
CREATE INDEX "FollowUp_quoteId_idx" ON "FollowUp"("quoteId");

-- CreateIndex
CREATE INDEX "FollowUp_jobId_idx" ON "FollowUp"("jobId");

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "Enquiry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

