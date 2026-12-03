-- Phase 2B, section 2: Xero mapping settings. Additive only -- two new
-- enums and one new table (one row per organisation), no change to any
-- existing table. No secrets in this table; backed up normally.

-- CreateEnum
CREATE TYPE "XeroSendStatus" AS ENUM ('DRAFT', 'AUTHORISED');

-- CreateEnum
CREATE TYPE "XeroSendMode" AS ENUM ('ON_CUSTOMER_SEND', 'MANUAL');

-- CreateTable
CREATE TABLE "XeroSettings" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "labourAccountCode" TEXT,
    "materialsAccountCode" TEXT,
    "noVatTaxType" TEXT,
    "vatTaxType" TEXT,
    "reverseChargeTaxType" TEXT,
    "sendStatus" "XeroSendStatus" NOT NULL DEFAULT 'DRAFT',
    "sendMode" "XeroSendMode" NOT NULL DEFAULT 'ON_CUSTOMER_SEND',
    "brandingThemeId" TEXT,
    "savedWithVatRegistered" BOOLEAN,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "XeroSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "XeroSettings_organisationId_key" ON "XeroSettings"("organisationId");

-- AddForeignKey
ALTER TABLE "XeroSettings" ADD CONSTRAINT "XeroSettings_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

