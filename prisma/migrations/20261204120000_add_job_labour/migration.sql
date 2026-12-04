-- Phase 3, section 3: JobLabour -- who actually worked on a job, on which
-- day, for how many hours (man-days = hours / Organisation.workingDayHours).
-- Additive only: one new enum and one new table. Deliberately NO backfill:
-- jobs completed before this have no labour rows and show "Labour not
-- recorded" -- labour history is never invented.

-- CreateEnum
CREATE TYPE "LabourSource" AS ENUM ('PLANNED', 'MY_DAY', 'MANUAL');

-- CreateTable
CREATE TABLE "JobLabour" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "hours" DECIMAL(4,2) NOT NULL DEFAULT 0,
    "source" "LabourSource" NOT NULL DEFAULT 'MANUAL',
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "JobLabour_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobLabour_organisationId_date_idx" ON "JobLabour"("organisationId", "date");

-- CreateIndex
CREATE INDEX "JobLabour_jobId_idx" ON "JobLabour"("jobId");

-- CreateIndex
CREATE INDEX "JobLabour_userId_date_idx" ON "JobLabour"("userId", "date");

-- AddForeignKey
ALTER TABLE "JobLabour" ADD CONSTRAINT "JobLabour_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobLabour" ADD CONSTRAINT "JobLabour_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobLabour" ADD CONSTRAINT "JobLabour_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

