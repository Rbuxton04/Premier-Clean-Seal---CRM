-- Phase 2B, section 4: the Xero copy of an invoice. Additive only -- five new
-- nullable columns and a unique index on xeroInvoiceId (Postgres allows any
-- number of NULLs under a unique index, so every existing row is fine).

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "xeroInvoiceId" TEXT,
ADD COLUMN     "xeroPushedHash" TEXT,
ADD COLUMN     "xeroStatus" TEXT,
ADD COLUMN     "xeroSyncError" TEXT,
ADD COLUMN     "xeroSyncedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_xeroInvoiceId_key" ON "Invoice"("xeroInvoiceId");

