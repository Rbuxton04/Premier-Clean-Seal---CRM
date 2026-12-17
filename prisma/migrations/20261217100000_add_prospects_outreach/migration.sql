-- Phase 4B, sections 1-2: commercial outreach -- prospects, their business
-- contacts and activity history; FollowUp/Enquiry links to a prospect; the
-- Settings -> Outreach call delay (working days after an email, default 3).
-- Additive only: new enums, new tables, nullable/defaulted columns. Nothing
-- is back-filled -- there were no prospects before this.

-- CreateEnum
CREATE TYPE "ProspectType" AS ENUM ('HOTEL', 'HOTEL_GROUP', 'FACILITIES_MANAGER', 'MAIN_CONTRACTOR', 'LETTING_AGENT', 'HOUSING_PROVIDER', 'OFFICE_OR_PUBLIC_BUILDING', 'OTHER');

-- CreateEnum
CREATE TYPE "ProspectStage" AS ENUM ('TO_CONTACT', 'CONTACTED', 'IN_CONVERSATION', 'SITE_VISIT', 'QUOTED', 'WON', 'LOST', 'NOT_NOW');

-- CreateEnum
CREATE TYPE "ProspectActivityKind" AS ENUM ('EMAIL_SENT', 'CALL', 'VOICEMAIL', 'MEETING', 'SITE_VISIT', 'LINKEDIN', 'LETTER', 'NOTE', 'STAGE_CHANGE');

-- CreateEnum
CREATE TYPE "ProspectOutcome" AS ENUM ('NO_ANSWER', 'SPOKE', 'INTERESTED', 'NOT_INTERESTED', 'CALL_BACK', 'SEND_INFO', 'BOOKED_VISIT');

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "outreachCallAfterDays" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "Enquiry" ADD COLUMN     "prospectId" TEXT;

-- AlterTable
ALTER TABLE "FollowUp" ADD COLUMN     "prospectId" TEXT;

-- CreateTable
CREATE TABLE "Prospect" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ProspectType" NOT NULL DEFAULT 'OTHER',
    "stage" "ProspectStage" NOT NULL DEFAULT 'TO_CONTACT',
    "town" TEXT,
    "region" TEXT,
    "postcode" TEXT,
    "website" TEXT,
    "hotelPropertyId" TEXT,
    "hotelGroupId" TEXT,
    "customerId" TEXT,
    "referralPartnerId" TEXT,
    "estimatedAnnualValue" DECIMAL(12,2),
    "rooms" INTEGER,
    "source" TEXT,
    "notes" TEXT,
    "nextActionDate" DATE,
    "notNowUntil" DATE,
    "lostReason" TEXT,
    "ownerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Prospect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProspectContact" (
    "id" TEXT NOT NULL,
    "prospectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ProspectContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProspectActivity" (
    "id" TEXT NOT NULL,
    "prospectId" TEXT NOT NULL,
    "contactId" TEXT,
    "kind" "ProspectActivityKind" NOT NULL,
    "outcome" "ProspectOutcome",
    "summary" TEXT,
    "fromStage" "ProspectStage",
    "toStage" "ProspectStage",
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProspectActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Prospect_organisationId_stage_idx" ON "Prospect"("organisationId", "stage");

-- CreateIndex
CREATE INDEX "Prospect_organisationId_nextActionDate_idx" ON "Prospect"("organisationId", "nextActionDate");

-- CreateIndex
CREATE INDEX "Prospect_hotelPropertyId_idx" ON "Prospect"("hotelPropertyId");

-- CreateIndex
CREATE INDEX "Prospect_hotelGroupId_idx" ON "Prospect"("hotelGroupId");

-- CreateIndex
CREATE INDEX "Prospect_customerId_idx" ON "Prospect"("customerId");

-- CreateIndex
CREATE INDEX "ProspectContact_prospectId_idx" ON "ProspectContact"("prospectId");

-- CreateIndex
CREATE INDEX "ProspectActivity_prospectId_occurredAt_idx" ON "ProspectActivity"("prospectId", "occurredAt");

-- CreateIndex
CREATE INDEX "ProspectActivity_kind_occurredAt_idx" ON "ProspectActivity"("kind", "occurredAt");

-- CreateIndex
CREATE INDEX "Enquiry_prospectId_idx" ON "Enquiry"("prospectId");

-- CreateIndex
CREATE INDEX "FollowUp_prospectId_idx" ON "FollowUp"("prospectId");

-- AddForeignKey
ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prospect" ADD CONSTRAINT "Prospect_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prospect" ADD CONSTRAINT "Prospect_hotelPropertyId_fkey" FOREIGN KEY ("hotelPropertyId") REFERENCES "HotelProperty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prospect" ADD CONSTRAINT "Prospect_hotelGroupId_fkey" FOREIGN KEY ("hotelGroupId") REFERENCES "HotelGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prospect" ADD CONSTRAINT "Prospect_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prospect" ADD CONSTRAINT "Prospect_referralPartnerId_fkey" FOREIGN KEY ("referralPartnerId") REFERENCES "ReferralPartner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Prospect" ADD CONSTRAINT "Prospect_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProspectContact" ADD CONSTRAINT "ProspectContact_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProspectActivity" ADD CONSTRAINT "ProspectActivity_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProspectActivity" ADD CONSTRAINT "ProspectActivity_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "ProspectContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

