-- Phase 2A, section 2: invoice line items + day-rate settings. The
-- CreateEnum/AlterTable/CreateTable/CreateIndex/AddForeignKey statements
-- below match an offline schema-to-schema prisma migrate diff
-- byte-for-byte; the backfill at the bottom is hand-written on top of
-- that, since a schema diff can't know what data should go IN a new
-- table.

-- CreateEnum
CREATE TYPE "LineItemKind" AS ENUM ('STANDARD', 'DAY_RATE', 'DEPOSIT_DEDUCTION');

-- CreateEnum
CREATE TYPE "CisCategory" AS ENUM ('LABOUR', 'MATERIALS');

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "dayRatePerOperativeGbp" DECIMAL(12,2),
ADD COLUMN     "minMetresPerOperative" INTEGER NOT NULL DEFAULT 125;

-- AlterTable
ALTER TABLE "QuoteLineItem" ADD COLUMN     "cisCategory" "CisCategory" NOT NULL DEFAULT 'LABOUR',
ADD COLUMN     "kind" "LineItemKind" NOT NULL DEFAULT 'STANDARD';

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "editUnlocked" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "InvoiceLineItem" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,
    "unit" TEXT NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "kind" "LineItemKind" NOT NULL DEFAULT 'STANDARD',
    "cisCategory" "CisCategory" NOT NULL DEFAULT 'LABOUR',

    CONSTRAINT "InvoiceLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoiceLineItem_invoiceId_idx" ON "InvoiceLineItem"("invoiceId");

-- AddForeignKey
ALTER TABLE "InvoiceLineItem" ADD CONSTRAINT "InvoiceLineItem_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Backfill: every existing invoice gets lines that reconcile to its
-- already-stored subtotal, or a single fallback line if they don't (or if
-- it has no job to read a price/deposit from at all). Each invoice is
-- matched by exactly one of the three INSERT statements below -- the
-- reconciling pair's WHERE clause and the fallback's WHERE clause are
-- each other's exact complement, so no invoice is double-backfilled or
-- skipped. Uses the same "md5(random + clock_timestamp + ...)" id
-- generation as the Drawings takeoff-files migration, to avoid a
-- pgcrypto dependency for gen_random_uuid().
-- ---------------------------------------------------------------------------

-- 1 of 2 for the reconciling case: a "Job price" line equal to the job's
-- price, for every invoice whose job price minus deposit paid exactly
-- equals the invoice's own stored subtotal (true of every invoice created
-- by completion.service.ts's finishJob to date, since that is exactly how
-- subtotal was computed there).
INSERT INTO "InvoiceLineItem" ("id", "invoiceId", "description", "quantity", "unit", "unitPrice", "total", "sortOrder", "kind", "cisCategory")
SELECT
  md5(random()::text || clock_timestamp()::text || i."id" || '-price'),
  i."id",
  'Job price — ' || j."jobNumber",
  1,
  'job',
  j."price",
  j."price",
  0,
  'STANDARD',
  'LABOUR'
FROM "Invoice" i
JOIN "Job" j ON j."id" = i."jobId"
WHERE (j."price" - j."depositPaid") = i."subtotal";

-- 2 of 2 for the reconciling case: a negative "Less: deposit paid" line,
-- only where a deposit was actually taken.
INSERT INTO "InvoiceLineItem" ("id", "invoiceId", "description", "quantity", "unit", "unitPrice", "total", "sortOrder", "kind", "cisCategory")
SELECT
  md5(random()::text || clock_timestamp()::text || i."id" || '-deposit'),
  i."id",
  'Less: deposit paid',
  1,
  'job',
  -j."depositPaid",
  -j."depositPaid",
  1,
  'DEPOSIT_DEDUCTION',
  'LABOUR'
FROM "Invoice" i
JOIN "Job" j ON j."id" = i."jobId"
WHERE (j."price" - j."depositPaid") = i."subtotal"
  AND j."depositPaid" > 0;

-- Fallback: one line equal to the stored subtotal, for any invoice with no
-- job at all, or whose job's price/deposit don't reconcile to it (not
-- expected on this app's own data, but handled rather than left blank).
INSERT INTO "InvoiceLineItem" ("id", "invoiceId", "description", "quantity", "unit", "unitPrice", "total", "sortOrder", "kind", "cisCategory")
SELECT
  md5(random()::text || clock_timestamp()::text || i."id" || '-fallback'),
  i."id",
  'Invoice total',
  1,
  'invoice',
  i."subtotal",
  i."subtotal",
  0,
  'STANDARD',
  'LABOUR'
FROM "Invoice" i
LEFT JOIN "Job" j ON j."id" = i."jobId"
WHERE j."id" IS NULL
   OR (j."price" - j."depositPaid") <> i."subtotal";
