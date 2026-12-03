-- Phase 3, section 1: operatives, working days, bank holidays, days off.
-- Additive only: three defaulted Organisation columns, a defaulted
-- User.isOperative (backfilled below), and two new tables + one enum.

-- CreateEnum
CREATE TYPE "AbsenceKind" AS ENUM ('HOLIDAY', 'TRAINING', 'UNAVAILABLE');

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "countBankHolidays" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "workingDayHours" DECIMAL(4,2) NOT NULL DEFAULT 8,
ADD COLUMN     "workingWeekdays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[];

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isOperative" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "StaffAbsence" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "kind" "AbsenceKind" NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "StaffAbsence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankHolidayCache" (
    "id" TEXT NOT NULL,
    "events" JSONB NOT NULL DEFAULT '[]',
    "fetchedAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "BankHolidayCache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StaffAbsence_organisationId_startDate_idx" ON "StaffAbsence"("organisationId", "startDate");

-- CreateIndex
CREATE INDEX "StaffAbsence_userId_idx" ON "StaffAbsence"("userId");

-- AddForeignKey
ALTER TABLE "StaffAbsence" ADD CONSTRAINT "StaffAbsence_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAbsence" ADD CONSTRAINT "StaffAbsence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill: everyone who already holds the TECHNICIAN role "works on the
-- tools". Directors with only ADMIN tick themselves on Settings -> Staff.
UPDATE "User" SET "isOperative" = true WHERE 'TECHNICIAN'::"Role" = ANY("roles");
