-- Phase 2B, section 3: link a customer to its Xero contact. Additive only --
-- two new nullable columns, no default needed, no backfill.

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "xeroContactId" TEXT,
ADD COLUMN     "xeroContactName" TEXT;

