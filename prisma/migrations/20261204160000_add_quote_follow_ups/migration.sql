-- Phase 4A, section 4 -- quote follow-ups and lost reasons. Additive only:
-- new nullable columns on Quote / Customer / SectorDefaults, one new
-- defaulted column on Organisation, one new table. Backfills below use
-- only history that really exists (timeline events and the unsubscribe
-- log); anything without history stays null.

-- CreateEnum
CREATE TYPE "QuoteLostReason" AS ENUM ('PRICE', 'TIMING', 'WENT_ELSEWHERE', 'NO_RESPONSE', 'DID_IT_THEMSELVES', 'SCOPE_CHANGED', 'OTHER');

-- CreateEnum
CREATE TYPE "QuoteFollowUpKind" AS ENUM ('CALL', 'EMAIL');

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "quoteFollowUpsFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "SectorDefaults" ADD COLUMN     "quoteFollowUpSteps" JSONB;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "unsubscribedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "followUpSnoozedUntil" DATE,
ADD COLUMN     "lostNote" TEXT,
ADD COLUMN     "lostReason" "QuoteLostReason",
ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "sentById" TEXT,
ADD COLUMN     "viewedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "QuoteFollowUpLog" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "kind" "QuoteFollowUpKind" NOT NULL,
    "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error" TEXT,
    "ranBy" TEXT,

    CONSTRAINT "QuoteFollowUpLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuoteFollowUpLog_ranAt_idx" ON "QuoteFollowUpLog"("ranAt");

-- CreateIndex
CREATE UNIQUE INDEX "QuoteFollowUpLog_quoteId_step_key" ON "QuoteFollowUpLog"("quoteId", "step");

-- AddForeignKey
ALTER TABLE "QuoteFollowUpLog" ADD CONSTRAINT "QuoteFollowUpLog_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill Quote.sentAt / viewedAt from the FIRST matching timeline event.
-- Those events carry the customer and the quote number in the title
-- ("Quote #Q-0001 emailed to customer", "Quote #Q-0001 viewed by
-- customer..."), not a quote id. Quotes with no such event stay null.
UPDATE "Quote" q
SET "sentAt" = t.first_at
FROM (
  SELECT q2.id AS quote_id, MIN(te."createdAt") AS first_at
  FROM "Quote" q2
  JOIN "TimelineEvent" te
    ON te."customerId" = q2."customerId"
   AND te.type = 'QUOTE_SENT'
   AND te.title LIKE 'Quote ' || q2."quoteNumber" || ' %'
  GROUP BY q2.id
) t
WHERE q.id = t.quote_id AND q."sentAt" IS NULL;

UPDATE "Quote" q
SET "viewedAt" = t.first_at
FROM (
  SELECT q2.id AS quote_id, MIN(te."createdAt") AS first_at
  FROM "Quote" q2
  JOIN "TimelineEvent" te
    ON te."customerId" = q2."customerId"
   AND te.type = 'QUOTE_VIEWED'
   AND te.title LIKE 'Quote ' || q2."quoteNumber" || ' %'
  GROUP BY q2.id
) t
WHERE q.id = t.quote_id AND q."viewedAt" IS NULL;

-- Backfill Customer.unsubscribedAt for customers who are opted out now AND
-- whose latest unsubscribe (link or spam complaint) in the communication
-- log is newer than their latest re-subscribe.
UPDATE "Customer" c
SET "unsubscribedAt" = u.last_unsub
FROM (
  SELECT cl."customerId",
         MAX(cl."createdAt") FILTER (WHERE cl.body LIKE 'Customer unsubscribed from marketing emails%' OR cl.body LIKE 'Customer marked this email as spam%') AS last_unsub,
         MAX(cl."createdAt") FILTER (WHERE cl.body LIKE 'Customer re-subscribed to marketing emails%') AS last_resub
  FROM "CommunicationLog" cl
  WHERE cl.direction = 'INBOUND' AND cl.channel = 'EMAIL'
  GROUP BY cl."customerId"
) u
WHERE c.id = u."customerId"
  AND c."marketingEmail" = false
  AND u.last_unsub IS NOT NULL
  AND (u.last_resub IS NULL OR u.last_resub < u.last_unsub)
  AND c."unsubscribedAt" IS NULL;

-- Seed the starting quote follow-up schedule on every existing sector row:
-- step 1 (call reminder for the sender, +3 working days) ON; steps 2 and 3
-- (customer emails, +7 / +14) OFF until the owner switches them on.
UPDATE "SectorDefaults"
SET "quoteFollowUpSteps" = '[{"step":1,"kind":"CALL","enabled":true,"offsetDays":3,"subject":"","body":""},{"step":2,"kind":"EMAIL","enabled":false,"offsetDays":7,"subject":"Your quote {quoteNumber} from Premier Clean & Seal","body":"Hi {name},\n\nJust checking our quote {quoteNumber} for {total} reached you safely. You can look over it and accept it online here:\n{link}\n\nIf anything needs changing, or you have any questions, just reply to this email.\n\nThanks,\n{senderName}\nPremier Clean & Seal"},{"step":3,"kind":"EMAIL","enabled":false,"offsetDays":14,"subject":"Your quote {quoteNumber} is valid until {expiry}","body":"Hi {name},\n\nA last quick note about our quote {quoteNumber} for {total} -- it''s valid until {expiry}. If you''d like to go ahead, you can accept it here:\n{link}\n\nIf the timing isn''t right or you''ve gone another way, no problem at all -- thanks for considering us.\n\n{senderName}\nPremier Clean & Seal"}]'::jsonb
WHERE "quoteFollowUpSteps" IS NULL;
