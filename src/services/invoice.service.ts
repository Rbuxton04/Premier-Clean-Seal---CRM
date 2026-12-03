import { randomBytes } from "crypto";
import type { Prisma, PaymentStatus, PaymentMethod, Sector, LineItemKind, CisCategory } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID, getOrgSettings } from "@/lib/settings";
import { appUrl } from "@/lib/url";
import { isResendConfigured, sendInvoiceEmail } from "@/lib/email/resend";
import { renderInvoicePdfBuffer, type InvoicePdfData } from "@/lib/pdf/invoice-pdf";
import { formatGBP } from "@/lib/utils";
import { deriveInvoiceStatus, type PaymentForStatus } from "@/lib/invoice-payment-math";
import { computeTotalsFromLines } from "@/lib/invoice-line-math";
import { splitLinesByCisCategory } from "@/lib/cis-math";
import { resolveInvoiceDueDate, paymentTermsInWords } from "@/lib/due-date-math";
import { getSectorDefault } from "@/services/sector-defaults.service";

// Explicit hand-written return types — see the Prisma typing note in
// customer.service.ts. Invoice has no organisationId column of its own, so
// tenancy is scoped through the customer relation.
export type InvoiceListItem = {
  id: string;
  invoiceNumber: string;
  amount: unknown;
  status: string;
  sector: Sector;
  /** Phase 2A, section 3. */
  poNumber: string | null;
  dueDate: Date;
  createdAt: Date;
  customer: { id: string; name: string };
  job: { id: string; jobNumber: string } | null;
  /** Phase 2B, section 4 -- only shown when Xero is connected. */
  xeroInvoiceId: string | null;
  xeroStatus: string | null;
  xeroSyncError: string | null;
  /** Phase 2B, section 5 -- set by the Xero payment sync when the owner should look (CIS / short payment, voided in Xero). */
  xeroPaymentFlag: string | null;
};

export type InvoicePaymentItem = {
  id: string;
  amount: unknown;
  cisDeducted: unknown;
  paidOn: Date;
  method: PaymentMethod;
  reference: string | null;
  source: string;
  createdById: string | null;
  createdAt: Date;
  deletedAt: Date | null;
};

export type InvoiceTimelineItem = { id: string; type: string; title: string; createdAt: Date };

export type InvoiceLineItemRow = {
  id: string;
  description: string;
  quantity: unknown;
  unit: string;
  unitPrice: unknown;
  total: unknown;
  sortOrder: number;
  kind: LineItemKind;
  cisCategory: CisCategory;
};

export type InvoiceDetail = {
  id: string;
  invoiceNumber: string;
  subtotal: unknown;
  vatApplied: boolean;
  vatRatePercent: unknown;
  vatAmount: unknown;
  amount: unknown;
  status: string;
  sector: Sector;
  /** Phase 2A, section 3 -- defaults from the job's own PO number; editable. */
  poNumber: string | null;
  /** Phase 2A, section 4 -- the CIS snapshot, all null when cisApplies is false. */
  cisApplies: boolean;
  cisRatePercent: unknown;
  cisLabourTotal: unknown;
  cisMaterialsTotal: unknown;
  cisDeductionExpected: unknown;
  amountDueAfterCis: unknown;
  /** Phase 2A, section 4.8 -- VAT domestic reverse charge seam. */
  reverseCharge: boolean;
  /** Phase 2A, section 5 -- "Pause chasing" on the detail page. */
  chasersPausedAt: Date | null;
  dueDate: Date;
  paidAt: Date | null;
  sentAt: Date | null;
  viewToken: string | null;
  editUnlocked: boolean;
  /** Phase 2B, section 5 -- see InvoiceListItem.xeroPaymentFlag. */
  xeroPaymentFlag: string | null;
  pdfUrl: string | null;
  createdAt: Date;
  customer: {
    id: string; name: string; company: string | null; email: string | null; poRequired: boolean;
    paymentTermsDays: number | null; paymentTermsEndOfMonth: boolean;
  };
  job: {
    id: string;
    jobNumber: string;
    price: unknown;
    depositPaid: unknown;
    property: { addressLine1: string; postcode: string } | null;
  } | null;
  payments: InvoicePaymentItem[];
  lineItems: InvoiceLineItemRow[];
};

const listInclude = {
  customer: { select: { id: true, name: true } },
  job: { select: { id: true, jobNumber: true } },
};

const detailInclude = {
  customer: { select: { id: true, name: true, company: true, email: true, poRequired: true, paymentTermsDays: true, paymentTermsEndOfMonth: true } },
  job: {
    select: {
      id: true,
      jobNumber: true,
      price: true,
      depositPaid: true,
      property: { select: { addressLine1: true, postcode: true } },
    },
  },
  payments: { orderBy: { paidOn: "asc" as const } },
  lineItems: { orderBy: { sortOrder: "asc" as const } },
};

/** Whether the invoice's lines can still be edited -- see the schema comment on Invoice.editUnlocked. */
export function isInvoiceLineEditLocked(invoice: { sentAt: Date | null; editUnlocked: boolean }, hasActivePayment: boolean): boolean {
  if (invoice.editUnlocked) return false;
  return Boolean(invoice.sentAt) || hasActivePayment;
}

export type InvoiceListFilters = {
  /** Bounds the invoice's createdAt -- the same field the list already sorts and displays as its date column. */
  from?: Date;
  /** Exclusive upper bound. */
  to?: Date;
  customerId?: string;
  status?: PaymentStatus;
  /** Matched against invoice number, customer name (both contains/insensitive), and amount (exact, if q parses as a plain number). */
  q?: string;
  sector?: Sector;
  /** Phase 2B, section 5 -- only invoices the Xero payment sync flagged. */
  xeroFlagged?: boolean;
};

export async function listInvoices(filters: InvoiceListFilters = {}): Promise<InvoiceListItem[]> {
  const { from, to, customerId, status, q, sector, xeroFlagged } = filters;
  const now = new Date();
  const trimmedQ = q?.trim();
  // Decimal columns can't be substring-matched by Prisma without raw SQL, so
  // a query that parses cleanly as a plain number (e.g. "150" or "150.00")
  // matches the amount exactly; invoice number and customer name still get
  // a normal contains match either way.
  const numericQ = trimmedQ && /^\d+(\.\d{1,2})?$/.test(trimmedQ) ? Number(trimmedQ) : null;

  const conditions: Prisma.InvoiceWhereInput[] = [
    { customer: { organisationId: ORG_ID, deletedAt: null } },
    { deletedAt: null },
  ];
  if (from || to) conditions.push({ createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } });
  if (customerId) conditions.push({ customerId });
  if (sector) conditions.push({ sector });
  if (xeroFlagged) conditions.push({ xeroPaymentFlag: { not: null } });
  if (status === "OVERDUE") {
    // Same "overdue" definition as the Finance area (finance.service.ts):
    // explicitly OVERDUE, or unpaid/partially-paid and past its due date --
    // an invoice can be overdue in practice without ever having its status
    // field flipped to OVERDUE.
    conditions.push({ OR: [{ status: "OVERDUE" }, { status: { in: ["UNPAID", "PARTIALLY_PAID"] }, dueDate: { lt: now } }] });
  } else if (status) {
    conditions.push({ status });
  }
  if (trimmedQ) {
    conditions.push({
      OR: [
        { invoiceNumber: { contains: trimmedQ, mode: "insensitive" } },
        { customer: { name: { contains: trimmedQ, mode: "insensitive" } } },
        // Phase 2A, section 3 -- PO/order number is searchable too.
        { poNumber: { contains: trimmedQ, mode: "insensitive" } },
        ...(numericQ != null ? [{ amount: { equals: numericQ } }] : []),
      ],
    });
  }

  const rows = await db.invoice.findMany({
    where: { AND: conditions },
    include: listInclude,
    orderBy: { createdAt: "desc" },
  });
  return rows as InvoiceListItem[];
}

export async function getInvoice(id: string): Promise<InvoiceDetail | null> {
  const row = await db.invoice.findFirst({
    where: { id, customer: { organisationId: ORG_ID, deletedAt: null }, deletedAt: null },
    include: detailInclude,
  });
  return row as InvoiceDetail | null;
}

export async function getInvoiceByJobId(jobId: string): Promise<InvoiceDetail | null> {
  const row = await db.invoice.findFirst({
    where: { jobId, deletedAt: null },
    include: detailInclude,
  });
  return row as InvoiceDetail | null;
}

/** Public, no-login lookup for the "Send by email" view link -- same pattern as quote.service.ts's getQuoteByToken. */
export async function getInvoiceByToken(token: string): Promise<InvoiceDetail | null> {
  const row = await db.invoice.findFirst({
    where: { viewToken: token, deletedAt: null, customer: { deletedAt: null } },
    include: detailInclude,
  });
  return row as InvoiceDetail | null;
}

/** The invoice detail page's own activity feed -- see the schema comment on TimelineEvent.invoiceId. */
export async function getInvoiceTimeline(invoiceId: string): Promise<InvoiceTimelineItem[]> {
  return db.timelineEvent.findMany({
    where: { invoiceId },
    select: { id: true, type: true, title: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Soft-delete ("void"): hides the invoice everywhere (it stops matching
 * every deletedAt: null query above) without touching its customer or job
 * — neither cascades, and the invoice number is never reused. Invoices are
 * financial records generally required to be retained (UK: ~6 years), so
 * this only ever hides, never erases — see the schema comment on
 * Invoice.deletedAt. Callers are responsible for the admin-only check;
 * this function trusts its caller.
 */
export async function softDeleteInvoice(id: string, userId: string | null): Promise<void> {
  const invoice = await db.invoice.update({
    where: { id },
    data: { deletedAt: new Date(), deletedById: userId },
  });
  const actor = userId ? await db.user.findUnique({ where: { id: userId }, select: { name: true } }) : null;
  await db.timelineEvent.create({
    data: {
      customerId: invoice.customerId,
      invoiceId: invoice.id,
      type: "INVOICE_DELETED",
      title: `Invoice ${invoice.invoiceNumber} voided${actor ? ` by ${actor.name}` : ""}`,
    },
  });
}

/** Editable independently of the customer/job it was raised from -- see the schema comment on Invoice.sector. No cascade (unlike Customer's) since an invoice is a single already-issued financial record, not a default other records inherit. */
export async function changeInvoiceSector(id: string, sector: Sector): Promise<{ previousSector: Sector }> {
  const current = await db.invoice.findUniqueOrThrow({ where: { id }, select: { sector: true } });
  await db.invoice.update({ where: { id }, data: { sector } });
  return { previousSector: current.sector };
}

/** Phase 2A, section 3 -- editable independently of the job it defaulted from. */
export async function updateInvoicePoNumber(id: string, poNumber: string | null): Promise<{ previousPoNumber: string | null }> {
  const current = await db.invoice.findUniqueOrThrow({ where: { id }, select: { poNumber: true } });
  await db.invoice.update({ where: { id }, data: { poNumber } });
  return { previousPoNumber: current.poNumber };
}

/**
 * Phase 2A, section 4.8 -- the owner (or an accountant) decides this per
 * invoice; this app never infers it. Turning it on recomputes VAT to zero
 * (reverse charge means the CUSTOMER accounts for VAT on their own
 * return, so this supplier charges none on the invoice); turning it off
 * restores the org's current VAT rate. Either way, the lines/subtotal
 * themselves are untouched -- only the VAT side of the totals changes.
 */
export async function updateInvoiceReverseCharge(id: string, reverseCharge: boolean): Promise<void> {
  const [invoice, lines, org] = await Promise.all([
    db.invoice.findUniqueOrThrow({ where: { id }, select: { vatApplied: true } }),
    db.invoiceLineItem.findMany({ where: { invoiceId: id }, select: { total: true } }),
    getOrgSettings(),
  ]);
  const totals = computeTotalsFromLines(
    lines.map((l) => ({ total: Number(l.total) })),
    reverseCharge ? { vatRegistered: false, vatRatePercent: 0 } : { vatRegistered: org.vatRegistered, vatRatePercent: Number(org.vatRatePercent) }
  );
  await db.invoice.update({
    where: { id },
    data: { reverseCharge, subtotal: totals.subtotal, vatApplied: totals.vatApplied, vatRatePercent: totals.vatRatePercent, vatAmount: totals.vatAmount, amount: totals.total },
  });
  await recomputeInvoiceStatus(id);
}

export async function restoreInvoice(id: string): Promise<void> {
  const invoice = await db.invoice.update({ where: { id }, data: { deletedAt: null, deletedById: null } });
  await db.timelineEvent.create({
    data: { customerId: invoice.customerId, invoiceId: invoice.id, type: "INVOICE_RESTORED", title: `Invoice ${invoice.invoiceNumber} restored` },
  });
}

/**
 * Always renders fresh from the invoice's CURRENT line items/totals --
 * never from the cached Invoice.pdfUrl file (nothing in this app actually
 * serves that URL; it's written at creation as a best-effort artifact
 * only). So an edited invoice's PDF is correct the moment it's
 * downloaded, with no separate "regenerate" step needed.
 */
function bankDetailsLinesFor(org: { bankAccountName: string | null; bankSortCode: string | null; bankAccountNumber: string | null; paymentInstructions: string | null }): string[] {
  const lines: string[] = [];
  if (org.bankAccountName) lines.push(`Account name: ${org.bankAccountName}`);
  if (org.bankSortCode) lines.push(`Sort code: ${org.bankSortCode}`);
  if (org.bankAccountNumber) lines.push(`Account number: ${org.bankAccountNumber}`);
  if (org.paymentInstructions) lines.push(org.paymentInstructions);
  return lines;
}

export async function getInvoicePdfBuffer(invoice: InvoiceDetail): Promise<Buffer> {
  const org = await getOrgSettings();
  const sectorDefault = await getSectorDefault(invoice.sector);
  const resolvedDays = invoice.customer.paymentTermsDays ?? sectorDefault.invoiceDueDays;
  const data: InvoicePdfData = {
    invoiceNumber: invoice.invoiceNumber,
    jobNumber: invoice.job?.jobNumber ?? null,
    createdAt: invoice.createdAt,
    dueDate: invoice.dueDate,
    customerName: invoice.customer.name,
    customerCompany: invoice.customer.company,
    propertyAddress: invoice.job?.property ? `${invoice.job.property.addressLine1}, ${invoice.job.property.postcode}` : null,
    poNumber: invoice.poNumber,
    lines: invoice.lineItems.map((l) => ({ description: l.description, quantity: Number(l.quantity), unit: l.unit, unitPrice: Number(l.unitPrice), total: Number(l.total) })),
    subtotal: Number(invoice.subtotal),
    vatApplied: invoice.vatApplied,
    vatRatePercent: Number(invoice.vatRatePercent),
    vatAmount: Number(invoice.vatAmount),
    amount: Number(invoice.amount),
    cis: invoice.cisApplies
      ? {
          legalName: org.legalName,
          utr: org.utr,
          cisRatePercent: Number(invoice.cisRatePercent ?? 0),
          cisLabourTotal: Number(invoice.cisLabourTotal ?? 0),
          cisMaterialsTotal: Number(invoice.cisMaterialsTotal ?? 0),
          cisDeductionExpected: Number(invoice.cisDeductionExpected ?? 0),
          amountDueAfterCis: Number(invoice.amountDueAfterCis ?? 0),
        }
      : undefined,
    reverseChargeWording: invoice.reverseCharge ? org.reverseChargeWording : null,
    paymentTermsWords: paymentTermsInWords(
      { paymentTermsDays: invoice.customer.paymentTermsDays, paymentTermsEndOfMonth: invoice.customer.paymentTermsEndOfMonth },
      resolvedDays
    ),
    bankDetailsLines: bankDetailsLinesFor(org),
  };
  return renderInvoicePdfBuffer(data);
}

// ---------------------------------------------------------------------------
// Phase 2A, section 1 -- payments, derived status, send by email.
// ---------------------------------------------------------------------------

/**
 * The one place status/paidAt get written after an invoice is created --
 * recomputes both from the sum of non-deleted payments (deriveInvoiceStatus
 * in src/lib/invoice-payment-math.ts) and keeps the linked job's own
 * paymentStatus/balanceDue in step: the deposit still counts as already
 * paid, and the job becomes PAID exactly when its invoice does. Called
 * after every payment create/undo -- never call db.invoice.update({status})
 * directly anywhere else.
 */
export async function recomputeInvoiceStatus(invoiceId: string) {
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { payments: true, job: true },
  });

  const forStatus: PaymentForStatus[] = invoice.payments.map((p) => ({
    amount: Number(p.amount),
    cisDeducted: Number(p.cisDeducted),
    paidOn: p.paidOn,
    deletedAt: p.deletedAt,
  }));
  const derived = deriveInvoiceStatus(Number(invoice.amount), forStatus);

  await db.invoice.update({
    where: { id: invoiceId },
    data: { status: derived.status, paidAt: derived.paidAt },
  });

  if (invoice.job) {
    const jobPrice = Number(invoice.job.price);
    const depositPaid = Number(invoice.job.depositPaid);
    let paymentStatus: PaymentStatus;
    let balanceDue: number;
    if (derived.status === "PAID") {
      paymentStatus = "PAID";
      balanceDue = 0;
    } else if (derived.status === "PARTIALLY_PAID") {
      paymentStatus = "PARTIALLY_PAID";
      balanceDue = Math.max(0, derived.balance);
    } else {
      paymentStatus = depositPaid > 0 ? "DEPOSIT_PAID" : "UNPAID";
      balanceDue = +(jobPrice - depositPaid).toFixed(2);
    }
    await db.job.update({ where: { id: invoice.job.id }, data: { paymentStatus, balanceDue } });
  }

  return derived;
}

export type RecordPaymentInput = {
  amount: number;
  cisDeducted?: number;
  paidOn: Date;
  method: PaymentMethod;
  reference?: string | null;
  createdById: string | null;
};

export async function recordPayment(invoiceId: string, input: RecordPaymentInput) {
  const payment = await db.invoicePayment.create({
    data: {
      invoiceId,
      amount: input.amount,
      cisDeducted: input.cisDeducted ?? 0,
      paidOn: input.paidOn,
      method: input.method,
      reference: input.reference || null,
      createdById: input.createdById,
    },
  });
  const derived = await recomputeInvoiceStatus(invoiceId);

  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { customerId: true, jobId: true, invoiceNumber: true } });
  await db.timelineEvent.create({
    data: {
      customerId: invoice.customerId,
      jobId: invoice.jobId,
      invoiceId,
      type: "PAYMENT_RECORDED",
      title: `Payment of ${formatGBP(input.amount)}${input.cisDeducted ? ` (+ ${formatGBP(input.cisDeducted)} CIS)` : ""} recorded against invoice ${invoice.invoiceNumber}${derived.overpaid ? " -- overpaid" : ""}`,
    },
  });

  return { payment, derived };
}

/** Undo = soft delete, never a hard delete -- the money trail stays, it just stops counting toward settled. */
export async function undoPayment(paymentId: string) {
  const payment = await db.invoicePayment.update({ where: { id: paymentId }, data: { deletedAt: new Date() } });
  const derived = await recomputeInvoiceStatus(payment.invoiceId);

  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: payment.invoiceId }, select: { customerId: true, jobId: true, invoiceNumber: true } });
  await db.timelineEvent.create({
    data: {
      customerId: invoice.customerId,
      jobId: invoice.jobId,
      invoiceId: payment.invoiceId,
      type: "PAYMENT_UNDONE",
      title: `Payment of ${formatGBP(Number(payment.amount))} undone on invoice ${invoice.invoiceNumber}`,
    },
  });

  return derived;
}

export type MarkPaidResult = { ok: true; invoiceNumber: string } | { ok: false; invoiceNumber: string; message: string };

/** "Mark as paid" quick action (section 1.5) -- records ONE payment for whatever's currently outstanding, on a chosen date. For tidying up invoices that were paid before this feature existed. */
export async function markInvoicePaidForBalance(
  invoiceId: string,
  paidOn: Date,
  method: PaymentMethod,
  createdById: string | null
): Promise<MarkPaidResult> {
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { payments: true } });
  const forStatus: PaymentForStatus[] = invoice.payments.map((p) => ({
    amount: Number(p.amount),
    cisDeducted: Number(p.cisDeducted),
    paidOn: p.paidOn,
    deletedAt: p.deletedAt,
  }));
  const current = deriveInvoiceStatus(Number(invoice.amount), forStatus);
  if (current.balance <= 0) {
    return { ok: false, invoiceNumber: invoice.invoiceNumber, message: "Already paid in full." };
  }
  await recordPayment(invoiceId, { amount: current.balance, paidOn, method, createdById });
  return { ok: true, invoiceNumber: invoice.invoiceNumber };
}

export type BulkMarkPaidResult = { marked: number; skipped: Array<{ invoiceNumber: string; message: string }> };

export async function bulkMarkInvoicesPaid(
  invoiceIds: string[],
  paidOn: Date,
  method: PaymentMethod,
  createdById: string | null
): Promise<BulkMarkPaidResult> {
  let marked = 0;
  const skipped: Array<{ invoiceNumber: string; message: string }> = [];
  for (const id of invoiceIds) {
    const result = await markInvoicePaidForBalance(id, paidOn, method, createdById);
    if (result.ok) marked++;
    else skipped.push({ invoiceNumber: result.invoiceNumber, message: result.message });
  }
  return { marked, skipped };
}

export type SendInvoiceResult = { emailed: boolean; to: string | null; viewUrl: string; pdfHref: string };

/**
 * "Send by email" (section 1.6). Always ensures a view token exists (so
 * staff have a shareable link even when the email leg can't run), but only
 * sets Invoice.sentAt and logs it as sent when an email actually went out
 * -- an invoice with no real send yet stays editable (section 2) and out of
 * the chaser run (section 5), which an unsent "send" attempt shouldn't
 * change.
 */
export async function sendInvoice(id: string): Promise<SendInvoiceResult> {
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id }, include: { customer: { select: { name: true, email: true } } } });

  const token = invoice.viewToken ?? randomBytes(24).toString("hex");
  if (!invoice.viewToken) {
    await db.invoice.update({ where: { id }, data: { viewToken: token } });
  }
  const viewUrl = `${appUrl()}/invoice/${token}`;
  const pdfHref = `/api/invoices/${id}/pdf`;

  if (!invoice.customer.email) {
    return { emailed: false, to: null, viewUrl, pdfHref };
  }

  if (!isResendConfigured()) {
    return { emailed: false, to: invoice.customer.email, viewUrl, pdfHref };
  }

  const refreshed = (await getInvoice(id))!;
  const orgForPayment = await getOrgSettings();
  const bankLines = bankDetailsLinesFor(orgForPayment);
  const paymentDetailsHtml = bankLines.length > 0
    ? `<div style="margin:16px 0; padding:12px; background:#F5F3FA; border-radius:6px; font-size:13px;">${bankLines.map((l) => `<p style="margin:0;">${l}</p>`).join("")}</div>`
    : "";

  let cisHtml = "";
  if (refreshed.cisApplies) {
    const org = await getOrgSettings();
    const rate = Number(refreshed.cisRatePercent ?? 0);
    cisHtml = `
      <div style="margin:16px 0; padding:12px; background:#F5F3FA; border-radius:6px; font-size:13px;">
        <p style="margin:0 0 6px; font-weight:600;">CIS deduction</p>
        ${org.legalName ? `<p style="margin:0;">${org.legalName}</p>` : ""}
        ${org.utr ? `<p style="margin:0;">UTR: ${org.utr}</p>` : ""}
        <p style="margin:6px 0 0;">Labour: ${formatGBP(Number(refreshed.cisLabourTotal ?? 0))} &nbsp; Materials: ${formatGBP(Number(refreshed.cisMaterialsTotal ?? 0))}</p>
        <p style="margin:4px 0 0;">${rate === 0 ? "Gross payment status — no CIS deduction" : `CIS deduction at ${rate}% on labour: ${formatGBP(Number(refreshed.cisDeductionExpected ?? 0))}`}</p>
        <p style="margin:4px 0 0; font-weight:600;">Amount payable after CIS: ${formatGBP(Number(refreshed.amountDueAfterCis ?? 0))}</p>
      </div>
    `;
  }

  try {
    const buffer = await getInvoicePdfBuffer(refreshed);
    await sendInvoiceEmail({
      to: invoice.customer.email,
      customerName: invoice.customer.name,
      invoiceNumber: invoice.invoiceNumber,
      amountDueFormatted: formatGBP(Number(invoice.amount)),
      dueDateFormatted: invoice.dueDate.toLocaleDateString("en-GB"),
      poNumber: invoice.poNumber,
      viewUrl,
      paymentDetailsHtml,
      cisHtml,
      pdfBuffer: buffer,
    });
  } catch {
    return { emailed: false, to: invoice.customer.email, viewUrl, pdfHref };
  }

  await db.invoice.update({ where: { id }, data: { sentAt: new Date() } });
  await db.communicationLog.create({
    data: {
      customerId: invoice.customerId,
      direction: "OUTBOUND",
      channel: "EMAIL",
      subject: `Invoice ${invoice.invoiceNumber} from Premier Clean & Seal`,
      body: `Invoice ${invoice.invoiceNumber} (${formatGBP(Number(invoice.amount))}, due ${invoice.dueDate.toLocaleDateString("en-GB")}) emailed to ${invoice.customer.email}.`,
    },
  });
  await db.timelineEvent.create({
    data: {
      customerId: invoice.customerId,
      jobId: invoice.jobId,
      invoiceId: id,
      type: "INVOICE_SENT",
      title: `Invoice ${invoice.invoiceNumber} emailed to ${invoice.customer.email}`,
    },
  });

  return { emailed: true, to: invoice.customer.email, viewUrl, pdfHref };
}

// ---------------------------------------------------------------------------
// Phase 2A, section 2 -- line items, editable until sent/paid.
// ---------------------------------------------------------------------------

async function recomputeInvoiceTotalsFromLines(invoiceId: string): Promise<void> {
  const [invoice, lines] = await Promise.all([
    db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { vatApplied: true, vatRatePercent: true, cisApplies: true, cisRatePercent: true } }),
    db.invoiceLineItem.findMany({ where: { invoiceId }, select: { total: true, cisCategory: true } }),
  ]);
  // vatApplied/vatRatePercent stay exactly as snapshotted when the invoice
  // was issued -- editing lines changes the base, never the rate that was
  // in force at issue. Same for cisRatePercent below -- only the
  // labour/materials split and the resulting deduction move with the lines.
  const totals = computeTotalsFromLines(
    lines.map((l) => ({ total: Number(l.total) })),
    { vatRegistered: invoice.vatApplied, vatRatePercent: Number(invoice.vatRatePercent) }
  );

  const data: Prisma.InvoiceUpdateInput = { subtotal: totals.subtotal, vatAmount: totals.vatAmount, amount: totals.total };
  if (invoice.cisApplies) {
    const { cisLabourTotal, cisMaterialsTotal } = splitLinesByCisCategory(lines.map((l) => ({ total: Number(l.total), cisCategory: l.cisCategory })));
    const rate = Number(invoice.cisRatePercent ?? 0);
    const cisDeductionExpected = +(cisLabourTotal * (rate / 100)).toFixed(2);
    data.cisLabourTotal = cisLabourTotal;
    data.cisMaterialsTotal = cisMaterialsTotal;
    data.cisDeductionExpected = cisDeductionExpected;
    data.amountDueAfterCis = +(totals.total - cisDeductionExpected).toFixed(2);
  }
  await db.invoice.update({ where: { id: invoiceId }, data });
  // The total the status is measured against just changed -- re-derive it
  // (e.g. a payment that exactly cleared the old total may no longer).
  await recomputeInvoiceStatus(invoiceId);
}

async function assertLineEditable(invoiceId: string): Promise<void> {
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { sentAt: true, editUnlocked: true, payments: { where: { deletedAt: null }, select: { id: true }, take: 1 } },
  });
  if (isInvoiceLineEditLocked(invoice, invoice.payments.length > 0)) {
    throw new Error("This invoice is locked for editing -- it's been sent or has a payment. An admin can unlock it.");
  }
}

export type LineItemInput = { description: string; quantity: number; unit: string; unitPrice: number; kind?: LineItemKind; cisCategory?: CisCategory };

export async function addLineItem(invoiceId: string, input: LineItemInput): Promise<void> {
  await assertLineEditable(invoiceId);
  const count = await db.invoiceLineItem.count({ where: { invoiceId } });
  await db.invoiceLineItem.create({
    data: {
      invoiceId,
      description: input.description,
      quantity: input.quantity,
      unit: input.unit,
      unitPrice: input.unitPrice,
      total: +(input.quantity * input.unitPrice).toFixed(2),
      sortOrder: count,
      kind: input.kind ?? "STANDARD",
      cisCategory: input.cisCategory ?? "LABOUR",
    },
  });
  await recomputeInvoiceTotalsFromLines(invoiceId);
}

export async function updateLineItem(invoiceId: string, lineId: string, input: LineItemInput): Promise<void> {
  await assertLineEditable(invoiceId);
  await db.invoiceLineItem.update({
    where: { id: lineId },
    data: {
      description: input.description,
      quantity: input.quantity,
      unit: input.unit,
      unitPrice: input.unitPrice,
      total: +(input.quantity * input.unitPrice).toFixed(2),
      kind: input.kind ?? "STANDARD",
      cisCategory: input.cisCategory ?? "LABOUR",
    },
  });
  await recomputeInvoiceTotalsFromLines(invoiceId);
}

export async function removeLineItem(invoiceId: string, lineId: string): Promise<void> {
  await assertLineEditable(invoiceId);
  await db.invoiceLineItem.delete({ where: { id: lineId } });
  await recomputeInvoiceTotalsFromLines(invoiceId);
}

/** Persists a full new ordering (drag/up-down reorder on the detail page) -- every id in orderedLineIds must belong to this invoice. */
export async function reorderLineItems(invoiceId: string, orderedLineIds: string[]): Promise<void> {
  await assertLineEditable(invoiceId);
  await db.$transaction(orderedLineIds.map((id, index) => db.invoiceLineItem.update({ where: { id, invoiceId }, data: { sortOrder: index } })));
}

/** Phase 2A, section 4 -- "Suggest materials from job": puts the job's recorded MaterialUsage cost in as one MATERIALS line, editable afterwards. The contractor may ask for receipts -- that's in the line's own description, not enforced here. */
export async function suggestMaterialsLineFromJob(invoiceId: string): Promise<{ added: boolean; amount: number }> {
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { jobId: true } });
  if (!invoice.jobId) return { added: false, amount: 0 };

  const materials = await db.materialUsage.findMany({ where: { jobId: invoice.jobId }, select: { cost: true } });
  const amount = +materials.reduce((sum, m) => sum + Number(m.cost ?? 0), 0).toFixed(2);
  if (amount <= 0) return { added: false, amount: 0 };

  await addLineItem(invoiceId, {
    description: "Materials (suggested from job -- the contractor may ask for receipts)",
    quantity: 1,
    unit: "each",
    unitPrice: amount,
    cisCategory: "MATERIALS",
  });
  return { added: true, amount };
}

export type UnlockResult = { invoiceNumber: string };

/** Admin-only override (enforced by the caller) -- lets editing resume on an invoice that's been sent or paid. Deliberately never re-locks itself; the audit entry (written by the caller, with the reason) is the record of why. */
export async function unlockInvoiceForEditing(invoiceId: string): Promise<UnlockResult> {
  const invoice = await db.invoice.update({ where: { id: invoiceId }, data: { editUnlocked: true } });
  await db.timelineEvent.create({
    data: { customerId: invoice.customerId, jobId: invoice.jobId, invoiceId, type: "INVOICE_UNLOCKED", title: `Invoice ${invoice.invoiceNumber} unlocked for editing` },
  });
  return { invoiceNumber: invoice.invoiceNumber };
}

// ---------------------------------------------------------------------------
// Phase 2A, section 5 -- payment terms, recomputed on an unsent invoice
// when the customer's own terms change (resolveInvoiceDueDate is the
// same function completion.service.ts uses at creation).
// ---------------------------------------------------------------------------

export async function recomputeDueDatesForCustomer(customerId: string): Promise<number> {
  const customer = await db.customer.findUniqueOrThrow({
    where: { id: customerId },
    select: { paymentTermsDays: true, paymentTermsEndOfMonth: true },
  });
  // Never touches a sent invoice -- the due date on something already in
  // the customer's hands must never move retroactively.
  const invoices = await db.invoice.findMany({
    where: { customerId, sentAt: null, deletedAt: null },
    select: { id: true, sector: true, createdAt: true },
  });

  let updated = 0;
  for (const inv of invoices) {
    const sectorDefault = await getSectorDefault(inv.sector);
    const dueDate = resolveInvoiceDueDate(
      inv.createdAt,
      { paymentTermsDays: customer.paymentTermsDays, paymentTermsEndOfMonth: customer.paymentTermsEndOfMonth },
      sectorDefault.invoiceDueDays
    );
    await db.invoice.update({ where: { id: inv.id }, data: { dueDate } });
    updated++;
  }
  return updated;
}
