import { createPartnerThankYou } from "@/services/partner.service";
import { db } from "@/lib/db";
import { ORG_ID, getOrgSettings } from "@/lib/settings";
import { nextDocumentNumber } from "@/lib/numbering";
import { isSupabaseStorageConfigured, uploadFile } from "@/lib/storage/supabase";
import { renderWarrantyPdfBuffer } from "@/lib/pdf/warranty-pdf";
import { renderInvoicePdfBuffer } from "@/lib/pdf/invoice-pdf";
import { applicationAreaLabels } from "@/validators/completion";
import type { CompletionInput } from "@/validators/completion";
import { decrementStockForUsage } from "@/services/materials.service";
import { getSectorDefault } from "@/services/sector-defaults.service";
import { computeTotalsFromLines, lineTotal } from "@/lib/invoice-line-math";
import { computeCisSnapshot } from "@/lib/cis-math";
import { resolveInvoiceDueDate, paymentTermsInWords } from "@/lib/due-date-math";
import { labourSpan } from "@/lib/labour-math";
import { DEFAULT_START_TIME, dateToUkWallTime, ukWallTimeToDate } from "@/lib/crew-booking";
import { toIsoDate } from "@/lib/crew-capacity";
import { replaceJobLabour, validateLabourRows, type LabourInputRow } from "@/services/labour.service";

/**
 * Phase 3: Job.actualStart/actualEnd from the labour when the form left
 * them blank. Start = the first labour day at the earliest My day start
 * (else that day's booked start time, else 09:00 UK). End = the last labour
 * day's latest My day finish, else now if that's today, else start time +
 * the longest hours logged that day.
 */
async function actualTimesFromLabour(jobId: string, rows: LabourInputRow[]): Promise<{ start: Date; end: Date } | null> {
  const span = labourSpan(rows);
  if (!span) return null;
  const [timed, bookings] = await Promise.all([
    db.jobLabour.findMany({ where: { jobId, deletedAt: null, date: { in: [new Date(`${span.first}T00:00:00.000Z`), new Date(`${span.last}T00:00:00.000Z`)] } }, select: { date: true, startedAt: true, finishedAt: true } }),
    db.jobBooking.findMany({ where: { jobId, date: { in: [new Date(`${span.first}T00:00:00.000Z`), new Date(`${span.last}T00:00:00.000Z`)] } }, select: { date: true, startTime: true } }),
  ]);
  const timeOn = (d: string) => bookings.filter((b) => toIsoDate(b.date) === d).map((b) => b.startTime).filter((t): t is string => !!t).sort()[0] ?? DEFAULT_START_TIME;
  const starts = timed.filter((t) => toIsoDate(t.date) === span.first && t.startedAt).map((t) => t.startedAt!.getTime());
  const finishes = timed.filter((t) => toIsoDate(t.date) === span.last && t.finishedAt).map((t) => t.finishedAt!.getTime());
  const start = starts.length ? new Date(Math.min(...starts)) : ukWallTimeToDate(span.first, timeOn(span.first));
  let end: Date;
  if (finishes.length) end = new Date(Math.max(...finishes));
  else if (span.last === dateToUkWallTime(new Date()).date) end = new Date();
  else {
    const longest = Math.max(...rows.filter((r) => r.date === span.last).map((r) => r.hours));
    end = new Date(ukWallTimeToDate(span.last, timeOn(span.last)).getTime() + longest * 3_600_000);
  }
  return { start, end: end < start ? start : end };
}

function addMonths(d: Date, months: number): Date {
  const result = new Date(d);
  result.setMonth(result.getMonth() + months);
  return result;
}

/** Finds a matching Product row, or creates one (manufacturer "Custom") for
 * a free-typed colour that isn't in the catalogue yet — so it's reusable
 * next time too. */
async function resolveProductId(m: { productId?: string; productText: string; colour: string }): Promise<string> {
  if (m.productId) return m.productId;
  const existing = await db.product.findFirst({
    where: { organisationId: ORG_ID, name: m.productText, colour: m.colour },
  });
  if (existing) return existing.id;
  const created = await db.product.create({
    data: { organisationId: ORG_ID, manufacturer: "Custom", name: m.productText, colour: m.colour },
  });
  return created.id;
}

export type FinishJobResult = {
  jobId: string;
  warrantyId: string;
  invoiceId: string;
  invoiceNumber: string;
  photosSaved: number;
  signatureSaved: boolean;
};

/**
 * The Milestone 6 "Finish & generate" action: marks the job completed and
 * creates everything downstream of that in one place — materials, warranty +
 * certificate, invoice, the property work-log entry, the next marketing
 * reminder, and the timeline trail. Photos and the signature are already
 * uploaded to R2 by the browser (see completion-wizard.tsx) by the time this
 * runs — this just records the resulting URLs as MediaFile rows.
 */
export async function finishJob(jobId: string, input: CompletionInput, actorId: string | null = null): Promise<FinishJobResult> {
  const job = await db.job.findUniqueOrThrow({
    where: { id: jobId },
    include: {
      customer: true,
      property: true,
      quote: { include: { lineItems: { orderBy: { sortOrder: "asc" } } } },
    },
  });
  const org = await getOrgSettings();
  // Sector Phase 1, section 5 -- a sector-specific override wins where set,
  // else the org-wide default above (null fields mean "use the org-wide
  // default"; invoiceDueDays is never null, so no org-wide fallback is
  // needed for it).
  const sectorDefault = await getSectorDefault(job.sector);
  const labourRows: LabourInputRow[] = (input.labour ?? []).map((r) => ({ userId: r.userId, date: r.date, hours: Math.round(r.hours * 100) / 100, note: r.note || null, source: r.source }));
  const labourError = validateLabourRows(labourRows);
  if (labourError) throw new Error(labourError);
  const fromLabour = await actualTimesFromLabour(jobId, labourRows);
  const actualEnd = input.actualEnd ?? job.actualEnd ?? fromLabour?.end ?? new Date();
  const actualStart = input.actualStart ?? job.actualStart ?? fromLabour?.start ?? job.scheduledStart ?? actualEnd;

  const resolvedMaterials = await Promise.all(
    input.materials.map(async (m) => ({ ...m, productId: await resolveProductId(m) }))
  );
  await db.materialUsage.createMany({
    data: resolvedMaterials.map((m) => ({
      jobId,
      productId: m.productId,
      batchNumber: m.batchNumber || null,
      applicationArea: m.applicationArea,
      quantityUsed: m.quantityUsed,
      unit: m.unit,
      cost: m.cost ?? null,
    })),
  });

  // Auto-decrement stock for what was just recorded as used. Safe against
  // double-counting: the completion page (jobs/[id]/complete/page.tsx)
  // already redirects away from the wizard once a job is COMPLETED, so
  // finishJob only ever runs once per job under normal navigation. Each
  // decrement is independently best-effort -- a stock-tracking failure on
  // one product must never block the job from completing, so a thrown
  // error here is swallowed rather than propagated (manual stock
  // adjustment on the Materials page remains the reliable fallback).
  await Promise.all(
    resolvedMaterials.map((m) =>
      decrementStockForUsage(m.productId, m.quantityUsed).catch((err) => {
        console.error(`Stock decrement failed for product ${m.productId} on job ${jobId}`, err);
      })
    )
  );

  const signatureUrl: string | null = input.signatureUrl ?? null;
  if (signatureUrl) {
    await db.mediaFile.create({
      data: { organisationId: ORG_ID, jobId, customerId: job.customerId, kind: "SIGNATURE", url: signatureUrl, mimeType: "image/png", sizeBytes: 0 },
    });
  }

  let photosSaved = 0;
  for (const photo of input.photos ?? []) {
    await db.mediaFile.create({
      data: {
        organisationId: ORG_ID,
        jobId,
        customerId: job.customerId,
        kind: "PHOTO",
        category: photo.category,
        url: photo.url,
        mimeType: photo.mimeType,
        sizeBytes: photo.sizeBytes,
      },
    });
    photosSaved++;
  }

  // Phase 3, section 3 -- who worked and for how long (validated above).
  if (labourRows.length) await replaceJobLabour(jobId, labourRows, actorId);

  await db.job.update({
    where: { id: jobId },
    data: {
      status: "COMPLETED",
      actualStart,
      actualEnd,
      completionNotes: input.completionNotes || null,
      metresInstalled: input.metresInstalled ?? null,
      customerSignature: signatureUrl,
      satisfactionRating: input.satisfactionRating ?? null,
    },
  });

  const warrantyMonths = sectorDefault.warrantyMonths ?? org.defaultWarrantyMonths;
  const warrantyStart = actualEnd;
  const warrantyEnd = addMonths(warrantyStart, warrantyMonths);
  const areaSummary = Array.from(new Set(resolvedMaterials.map((m) => applicationAreaLabels[m.applicationArea]))).join(", ");
  const coverage = `${warrantyMonths}-month warranty against installation defects covering: ${areaSummary || "the areas sealed during this job"}.`;

  const warranty = await db.warranty.create({
    data: { jobId, startDate: warrantyStart, endDate: warrantyEnd, coverage },
  });

  try {
    const buffer = await renderWarrantyPdfBuffer({
      jobNumber: job.jobNumber,
      customerName: job.customer.name,
      propertyAddress: job.property ? `${job.property.addressLine1}, ${job.property.postcode}` : null,
      startDate: warrantyStart,
      endDate: warrantyEnd,
      coverage,
      materials: resolvedMaterials.map((m) => ({ productLabel: m.productText, colour: m.colour, area: applicationAreaLabels[m.applicationArea] })),
    });
    if (isSupabaseStorageConfigured()) {
      const certificateUrl = await uploadFile(`jobs/${job.jobNumber}/warranty-certificate.pdf`, buffer, "application/pdf");
      await db.warranty.update({ where: { id: warranty.id }, data: { certificateUrl } });
    }
  } catch {
    // Best-effort — the warranty PDF route regenerates on demand regardless.
  }

  const price = Number(job.price);
  const depositPaid = Number(job.depositPaid);

  // Phase 2A, section 2 -- lines first, totals always computed FROM them
  // (computeTotalsFromLines), never the other way round. If the job came
  // from a quote, its lines are copied across as-is (each one's `total`
  // is already VAT-exclusive, same basis Invoice.subtotal has always
  // used) -- plus an "Adjustment" line if the job's price was changed
  // after conversion, and plus a deposit-deduction line if a deposit was
  // taken. Both of those are converted from the job's own VAT-inclusive
  // figures back to the quote's VAT-exclusive basis by the same divisor
  // the quote's own total/subtotal relationship implies -- a no-op while
  // vatApplied is false, as it is for every quote to date.
  type InvoiceLineDraft = { description: string; quantity: number; unit: string; unitPrice: number; total: number; kind: "STANDARD" | "DAY_RATE" | "DEPOSIT_DEDUCTION"; cisCategory: "LABOUR" | "MATERIALS"; sortOrder: number };
  const lines: InvoiceLineDraft[] = [];

  if (job.quote && job.quote.lineItems.length > 0) {
    for (const li of job.quote.lineItems) {
      lines.push({
        description: li.description,
        quantity: Number(li.quantity),
        unit: li.unit,
        unitPrice: Number(li.unitPrice),
        total: Number(li.total),
        kind: li.kind,
        cisCategory: li.cisCategory,
        sortOrder: lines.length,
      });
    }
    const quoteVatDivisor = 1 + Number(job.quote.vatRatePercent) / 100;
    const priceDiff = +(price - Number(job.quote.total)).toFixed(2);
    if (Math.abs(priceDiff) > 0.005) {
      const preVatDiff = +(priceDiff / quoteVatDivisor).toFixed(2);
      lines.push({ description: "Adjustment", quantity: 1, unit: "each", unitPrice: preVatDiff, total: preVatDiff, kind: "STANDARD", cisCategory: "LABOUR", sortOrder: lines.length });
    }
    if (depositPaid > 0) {
      const preVatDeposit = +(depositPaid / quoteVatDivisor).toFixed(2);
      lines.push({ description: "Less: deposit paid", quantity: 1, unit: "job", unitPrice: -preVatDeposit, total: -preVatDeposit, kind: "DEPOSIT_DEDUCTION", cisCategory: "LABOUR", sortOrder: lines.length });
    }
  } else {
    // No quote (or an empty one) -- a single job-price line, same basis
    // this app has always used (job.price treated as the VAT-exclusive
    // figure here, matching every invoice issued before this section).
    lines.push({ description: `Job price — ${job.jobNumber}`, quantity: 1, unit: "job", unitPrice: price, total: lineTotal(1, price), kind: "STANDARD", cisCategory: "LABOUR", sortOrder: 0 });
    if (depositPaid > 0) {
      lines.push({ description: "Less: deposit paid", quantity: 1, unit: "job", unitPrice: -depositPaid, total: -depositPaid, kind: "DEPOSIT_DEDUCTION", cisCategory: "LABOUR", sortOrder: lines.length });
    }
  }

  const totals = computeTotalsFromLines(lines, { vatRegistered: org.vatRegistered, vatRatePercent: Number(org.vatRatePercent) });
  // Phase 2A, section 4 -- cisApplies snapshots the customer's cisContractor
  // flag AT CREATION; it's never silently re-derived later even if the
  // customer's own flag changes afterwards (that would retroactively alter
  // an already-issued invoice's CIS treatment).
  const cis = computeCisSnapshot(job.customer.cisContractor, lines, org.cisStatus, totals.total);
  const invoiceNumber = await nextDocumentNumber(ORG_ID, "invoice");
  // Phase 2A, section 5 -- replaces the Phase 1 seam (sector default
  // only): the customer's own payment terms now win when set.
  const dueDate = resolveInvoiceDueDate(
    actualEnd,
    { paymentTermsDays: job.customer.paymentTermsDays, paymentTermsEndOfMonth: job.customer.paymentTermsEndOfMonth },
    sectorDefault.invoiceDueDays
  );

  const invoice = await db.invoice.create({
    data: {
      invoiceNumber,
      customerId: job.customerId,
      jobId,
      // The job's own sector -- Invoice is always created from a job here,
      // so there is no "else the customer's" branch to reach in practice,
      // but see the schema comment on Invoice.sector for the stated rule.
      sector: job.sector,
      // Phase 2A, section 3 -- defaults from the job's own PO number.
      poNumber: job.poNumber,
      subtotal: totals.subtotal,
      vatApplied: totals.vatApplied,
      vatRatePercent: totals.vatRatePercent,
      vatAmount: totals.vatAmount,
      amount: totals.total,
      cisApplies: cis.cisApplies,
      cisRatePercent: cis.cisRatePercent,
      cisLabourTotal: cis.cisLabourTotal,
      cisMaterialsTotal: cis.cisMaterialsTotal,
      cisDeductionExpected: cis.cisDeductionExpected,
      amountDueAfterCis: cis.amountDueAfterCis,
      status: "UNPAID",
      dueDate,
      lineItems: { create: lines.map((l) => ({ description: l.description, quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice, total: l.total, sortOrder: l.sortOrder, kind: l.kind, cisCategory: l.cisCategory })) },
    },
  });

  try {
    const buffer = await renderInvoicePdfBuffer({
      invoiceNumber,
      jobNumber: job.jobNumber,
      createdAt: invoice.createdAt,
      dueDate,
      customerName: job.customer.name,
      customerCompany: job.customer.company,
      propertyAddress: job.property ? `${job.property.addressLine1}, ${job.property.postcode}` : null,
      poNumber: job.poNumber,
      lines,
      subtotal: totals.subtotal,
      vatApplied: totals.vatApplied,
      vatRatePercent: totals.vatRatePercent,
      vatAmount: totals.vatAmount,
      amount: totals.total,
      paymentTermsWords: paymentTermsInWords(
        { paymentTermsDays: job.customer.paymentTermsDays, paymentTermsEndOfMonth: job.customer.paymentTermsEndOfMonth },
        job.customer.paymentTermsDays ?? sectorDefault.invoiceDueDays
      ),
      // Bank details are left empty here -- this cached copy is best-effort
      // only and never actually served (see the invoice.service.ts
      // comment on getInvoicePdfBuffer); every real download/email
      // regenerates fresh with the owner's current bank details.
      bankDetailsLines: [],
    });
    if (isSupabaseStorageConfigured()) {
      const pdfUrl = await uploadFile(`invoices/${invoiceNumber}.pdf`, buffer, "application/pdf");
      await db.invoice.update({ where: { id: invoice.id }, data: { pdfUrl } });
    }
  } catch {
    // Best-effort — the invoice PDF route regenerates on demand regardless.
  }

  // Sector Phase 1, section 5 -- marketingRemindersEnabled can switch a
  // whole sector off (e.g. commercial clients who don't want a reseal
  // nudge); when it's false, no reminder is scheduled at all rather than
  // scheduling one and leaving it stuck at SCHEDULED forever.
  const reminderMonths = sectorDefault.reminderMonths ?? org.defaultReminderMonths;
  let reminderDue: Date | null = null;
  if (sectorDefault.marketingRemindersEnabled) {
    const channels: Array<"EMAIL" | "SMS"> = [];
    if (job.customer.marketingEmail) channels.push("EMAIL");
    if (job.customer.marketingSms) channels.push("SMS");
    reminderDue = addMonths(actualEnd, reminderMonths);
    await db.marketingReminder.create({
      data: {
        organisationId: ORG_ID,
        customerId: job.customerId,
        jobId,
        dueDate: reminderDue,
        intervalMonths: reminderMonths,
        channels,
        status: "SCHEDULED",
      },
    });
  }

  if (job.propertyId && resolvedMaterials.length > 0) {
    const primary = resolvedMaterials[0];
    await db.propertyWorkLog.create({
      data: {
        propertyId: job.propertyId,
        description: `Job ${job.jobNumber} completed`,
        productId: primary.productId,
        productText: primary.productText,
        colour: primary.colour,
        area: primary.applicationArea,
        batchNumber: primary.batchNumber || null,
        completedAt: actualEnd,
      },
    });
  }

  await db.timelineEvent.createMany({
    data: [
      { customerId: job.customerId, jobId, type: "JOB_COMPLETED", title: `Job ${job.jobNumber} completed` },
      { customerId: job.customerId, jobId, type: "WARRANTY_ISSUED", title: `Warranty issued for job ${job.jobNumber} (${warrantyMonths} months)` },
      { customerId: job.customerId, jobId, type: "INVOICE_RAISED", title: `Invoice ${invoiceNumber} raised` },
      ...(reminderDue
        ? [{
            customerId: job.customerId,
            jobId,
            type: "REMINDER_SCHEDULED" as const,
            title: `${reminderMonths}-month reminder scheduled for ${reminderDue.toLocaleDateString("en-GB")}`,
          }]
        : []),
    ],
  });

  // Phase 4A, section 3 -- a job from a partner-referred enquiry: one
  // "thank the partner" follow-up for the job's lead (never a message).
  // Best-effort: it must never stop the job completing.
  await createPartnerThankYou(jobId, actorId).catch((err) => console.error(`Partner thank-you follow-up failed for job ${jobId}`, err));

  return {
    jobId,
    warrantyId: warranty.id,
    invoiceId: invoice.id,
    invoiceNumber,
    photosSaved,
    signatureSaved: Boolean(signatureUrl),
  };
}
