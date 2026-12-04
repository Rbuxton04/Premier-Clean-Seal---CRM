-- Phase 4A, section 5 -- Google review requests. Additive only: new
-- defaulted / nullable columns on Organisation, SectorDefaults and
-- Customer, one new table. Review requests start OFF for both sectors.

-- CreateEnum
CREATE TYPE "ReviewChannel" AS ENUM ('EMAIL', 'SMS', 'BOTH');

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "reviewDelayDays" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "reviewEmailBody" TEXT,
ADD COLUMN     "reviewEmailSubject" TEXT,
ADD COLUMN     "reviewLink" TEXT,
ADD COLUMN     "reviewReminderEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reviewSmsBody" TEXT;

-- AlterTable
ALTER TABLE "SectorDefaults" ADD COLUMN     "reviewRequestsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reviewRequestsEnabledAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "smsStoppedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ReviewRequest" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "channel" "ReviewChannel" NOT NULL,
    "token" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clickedAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "sentById" TEXT,

    CONSTRAINT "ReviewRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReviewRequest_jobId_key" ON "ReviewRequest"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewRequest_token_key" ON "ReviewRequest"("token");

-- CreateIndex
CREATE INDEX "ReviewRequest_customerId_sentAt_idx" ON "ReviewRequest"("customerId", "sentAt");

-- CreateIndex
CREATE INDEX "ReviewRequest_organisationId_sentAt_idx" ON "ReviewRequest"("organisationId", "sentAt");

-- AddForeignKey
ALTER TABLE "ReviewRequest" ADD CONSTRAINT "ReviewRequest_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewRequest" ADD CONSTRAINT "ReviewRequest_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewRequest" ADD CONSTRAINT "ReviewRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill Customer.smsStoppedAt for customers whose latest STOP-type text
-- (as recorded in the communication log by the Twilio webhook) is newer
-- than their latest START-type text, and who are opted out of SMS now.
UPDATE "Customer" c
SET "smsStoppedAt" = s.last_stop
FROM (
  SELECT cl."customerId",
         MAX(cl."createdAt") FILTER (WHERE UPPER(TRIM(cl.body)) IN ('STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT')) AS last_stop,
         MAX(cl."createdAt") FILTER (WHERE UPPER(TRIM(cl.body)) IN ('START', 'YES', 'UNSTOP')) AS last_start
  FROM "CommunicationLog" cl
  WHERE cl.direction = 'INBOUND' AND cl.channel = 'SMS'
  GROUP BY cl."customerId"
) s
WHERE c.id = s."customerId"
  AND c."marketingSms" = false
  AND s.last_stop IS NOT NULL
  AND (s.last_start IS NULL OR s.last_start < s.last_stop)
  AND c."smsStoppedAt" IS NULL;
