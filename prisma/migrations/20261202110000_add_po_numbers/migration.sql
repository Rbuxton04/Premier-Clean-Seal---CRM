-- Phase 2A, section 3: PO/order numbers. Purely additive, no backfill --
-- every existing row simply starts with poRequired=false / poNumber=null,
-- which is exactly today's (no-PO-tracking) behaviour. Matches an offline
-- schema-to-schema prisma migrate diff byte-for-byte.

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "poRequired" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "customerReference" TEXT;

-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "poNumber" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "poNumber" TEXT;
