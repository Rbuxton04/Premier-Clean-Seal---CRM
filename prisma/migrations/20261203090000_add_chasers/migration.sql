-- Phase 2A, section 5: payment terms + automatic overdue chasers. The
-- schema changes below match an offline schema-to-schema prisma migrate
-- diff byte-for-byte. The one piece of real data this migration seeds is
-- chaserSteps on both existing SectorDefaults rows -- sensible, courteous
-- default wording at the brief's own stated offsets ([-3, 1, 7, 14]), so
-- there is something real to turn on the moment chasersEnabled flips to
-- true. chasersEnabled itself stays false (its own column default) for
-- every org -- chasers are off until the owner switches them on.

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "bankAccountName" TEXT,
ADD COLUMN     "bankAccountNumber" TEXT,
ADD COLUMN     "bankSortCode" TEXT,
ADD COLUMN     "paymentInstructions" TEXT;

-- AlterTable
ALTER TABLE "SectorDefaults" ADD COLUMN     "chaserSteps" JSONB,
ADD COLUMN     "chasersEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "doNotChase" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paymentTermsDays" INTEGER,
ADD COLUMN     "paymentTermsEndOfMonth" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "chasersPausedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "InvoiceReminder" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "sentAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceReminder_invoiceId_step_key" ON "InvoiceReminder"("invoiceId", "step");

-- AddForeignKey
ALTER TABLE "InvoiceReminder" ADD CONSTRAINT "InvoiceReminder_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Seed default chaser steps on both existing SectorDefaults rows. Merge
-- fields ({name}, {invoiceNumber}, {amount}, {dueDate}, {daysOverdue},
-- {po}, {bankDetails}, {portalLink}) are rendered by
-- src/services/chaser.service.ts, not by anything in this migration.
UPDATE "SectorDefaults"
SET "chaserSteps" = $chaser$[
  {
    "offsetDays": -3,
    "subject": "Your invoice {invoiceNumber} is due soon",
    "body": "Hi {name},\n\nJust a friendly reminder that invoice {invoiceNumber} for {amount} is due on {dueDate}.\n\n{bankDetails}\n\nYou can view and download the invoice here: {portalLink}\n\nThanks,\nPremier Clean & Seal"
  },
  {
    "offsetDays": 1,
    "subject": "Invoice {invoiceNumber} is now overdue",
    "body": "Hi {name},\n\nInvoice {invoiceNumber} for {amount} was due on {dueDate} and is now overdue. If you have already paid, please disregard this message.\n\n{bankDetails}\n\nView the invoice: {portalLink}\n\nThanks,\nPremier Clean & Seal"
  },
  {
    "offsetDays": 7,
    "subject": "Overdue: invoice {invoiceNumber} ({daysOverdue} days)",
    "body": "Hi {name},\n\nInvoice {invoiceNumber} for {amount} is now {daysOverdue} days overdue. Please arrange payment as soon as possible, or get in touch if there is a query we can help with.\n\n{bankDetails}\n\nView the invoice: {portalLink}\n\nThanks,\nPremier Clean & Seal"
  },
  {
    "offsetDays": 14,
    "subject": "Please settle overdue invoice {invoiceNumber}",
    "body": "Hi {name},\n\nInvoice {invoiceNumber} for {amount} is now {daysOverdue} days overdue. Please settle this as soon as possible. If payment has already been sent, let us know so we can match it up.\n\n{bankDetails}\n\nView the invoice: {portalLink}\n\nThanks,\nPremier Clean & Seal"
  }
]$chaser$::jsonb;
