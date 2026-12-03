-- Phase 2B, section 5: payments back from Xero. Additive only -- a nullable
-- InvoicePayment.xeroPaymentId with a unique index (NULLs allowed, so every
-- existing MANUAL payment is fine), a nullable Invoice.xeroPaymentFlag, and
-- the new XeroSyncLog table + enum.

-- CreateEnum
CREATE TYPE "XeroSyncTrigger" AS ENUM ('CRON', 'MANUAL');

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "xeroPaymentFlag" TEXT;

-- AlterTable
ALTER TABLE "InvoicePayment" ADD COLUMN     "xeroPaymentId" TEXT;

-- CreateTable
CREATE TABLE "XeroSyncLog" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "trigger" "XeroSyncTrigger" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "invoicesChecked" INTEGER NOT NULL DEFAULT 0,
    "paymentsAdded" INTEGER NOT NULL DEFAULT 0,
    "paymentsRemoved" INTEGER NOT NULL DEFAULT 0,
    "invoicesFlagged" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "XeroSyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "XeroSyncLog_organisationId_startedAt_idx" ON "XeroSyncLog"("organisationId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvoicePayment_xeroPaymentId_key" ON "InvoicePayment"("xeroPaymentId");

-- AddForeignKey
ALTER TABLE "XeroSyncLog" ADD CONSTRAINT "XeroSyncLog_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

