-- Phase 4A, sections 2-3: lead sources and referral partners.
-- Additive only: new enums and tables (LeadSource, ReferralPartner,
-- PartnerActivity), nullable source/partner columns on Enquiry and
-- Customer, FollowUp.referralPartnerId, and Organisation.partnerQuietDays
-- (default 90). Deliberately NO backfill of any enquiry or customer's source:
-- existing records stay "Unknown source" until the owner sets them.
-- The only data written is the starter list of lead sources below, one per
-- kind per existing organisation (prisma/seed.ts does the same on a fresh
-- database, where no organisation exists yet when this runs).

-- CreateEnum
CREATE TYPE "LeadSourceKind" AS ENUM ('REFERRAL_PARTNER', 'CUSTOMER_REFERRAL', 'REPEAT', 'WEBSITE', 'GOOGLE', 'SOCIAL', 'OUTREACH', 'TENDER', 'OTHER');

-- CreateEnum
CREATE TYPE "PartnerTrade" AS ENUM ('PLUMBER', 'TILER', 'BATHROOM_FITTER', 'KITCHEN_FITTER', 'FLOORING', 'BUILDER', 'LETTING_AGENT', 'PROPERTY_MANAGER', 'OTHER');

-- CreateEnum
CREATE TYPE "PartnerStatus" AS ENUM ('ACTIVE', 'PROSPECT', 'INACTIVE');

-- CreateEnum
CREATE TYPE "PartnerActivityKind" AS ENUM ('CALL', 'VISIT', 'MESSAGE', 'NOTE');

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "partnerQuietDays" INTEGER NOT NULL DEFAULT 90;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "leadSourceId" TEXT;

-- AlterTable
ALTER TABLE "Enquiry" ADD COLUMN     "leadSourceId" TEXT,
ADD COLUMN     "referralPartnerId" TEXT,
ADD COLUMN     "referredByCustomerId" TEXT,
ADD COLUMN     "referrerName" TEXT;

-- AlterTable
ALTER TABLE "FollowUp" ADD COLUMN     "referralPartnerId" TEXT;

-- CreateTable
CREATE TABLE "LeadSource" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "LeadSourceKind" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferralPartner" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT,
    "trade" "PartnerTrade" NOT NULL DEFAULT 'OTHER',
    "phone" TEXT,
    "email" TEXT,
    "area" TEXT,
    "notes" TEXT,
    "status" "PartnerStatus" NOT NULL DEFAULT 'ACTIVE',
    "customerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ReferralPartner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerActivity" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "kind" "PartnerActivityKind" NOT NULL,
    "note" TEXT,
    "userId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "PartnerActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadSource_organisationId_sortOrder_idx" ON "LeadSource"("organisationId", "sortOrder");

-- CreateIndex
CREATE INDEX "ReferralPartner_organisationId_status_idx" ON "ReferralPartner"("organisationId", "status");

-- CreateIndex
CREATE INDEX "ReferralPartner_organisationId_name_idx" ON "ReferralPartner"("organisationId", "name");

-- CreateIndex
CREATE INDEX "PartnerActivity_partnerId_occurredAt_idx" ON "PartnerActivity"("partnerId", "occurredAt");

-- CreateIndex
CREATE INDEX "Enquiry_organisationId_leadSourceId_idx" ON "Enquiry"("organisationId", "leadSourceId");

-- CreateIndex
CREATE INDEX "Enquiry_referralPartnerId_idx" ON "Enquiry"("referralPartnerId");

-- CreateIndex
CREATE INDEX "FollowUp_referralPartnerId_idx" ON "FollowUp"("referralPartnerId");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_leadSourceId_fkey" FOREIGN KEY ("leadSourceId") REFERENCES "LeadSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_leadSourceId_fkey" FOREIGN KEY ("leadSourceId") REFERENCES "LeadSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_referralPartnerId_fkey" FOREIGN KEY ("referralPartnerId") REFERENCES "ReferralPartner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_referredByCustomerId_fkey" FOREIGN KEY ("referredByCustomerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_referralPartnerId_fkey" FOREIGN KEY ("referralPartnerId") REFERENCES "ReferralPartner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadSource" ADD CONSTRAINT "LeadSource_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralPartner" ADD CONSTRAINT "ReferralPartner_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralPartner" ADD CONSTRAINT "ReferralPartner_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerActivity" ADD CONSTRAINT "PartnerActivity_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerActivity" ADD CONSTRAINT "PartnerActivity_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "ReferralPartner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Seed: one lead source per kind, plain names, in this order.
INSERT INTO "LeadSource" ("id", "organisationId", "name", "kind", "active", "sortOrder", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || o."id" || s.kind), o."id", s.name, s.kind::"LeadSourceKind", true, s.sort, CURRENT_TIMESTAMP
FROM "Organisation" o
CROSS JOIN (VALUES
  ('REFERRAL_PARTNER', 'Trade referral (partner)', 10),
  ('CUSTOMER_REFERRAL', 'Customer referral', 20),
  ('REPEAT', 'Repeat customer', 30),
  ('WEBSITE', 'Website form', 40),
  ('GOOGLE', 'Google search / Maps', 50),
  ('SOCIAL', 'Social media', 60),
  ('OUTREACH', 'Our outreach', 70),
  ('TENDER', 'Tender / portal', 80),
  ('OTHER', 'Other', 90)
) AS s(kind, name, sort);
