import type { Prisma, PaymentStatus, Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { renderInvoicePdfBuffer, type InvoicePdfData } from "@/lib/pdf/invoice-pdf";

// Explicit hand-written return types — see the Prisma typing note in
// customer.service.ts. Invoice has no organisationId column of its own, so
// tenancy is scoped through the customer relation.
export type InvoiceListItem = {
  id: string;
  invoiceNumber: string;
  amount: unknown;
  status: string;
  sector: Sector;
  dueDate: Date;
  createdAt: Date;
  customer: { id: string; name: string };
  job: { id: string; jobNumber: string } | null;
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
  dueDate: Date;
  paidAt: Date | null;
  pdfUrl: string | null;
  createdAt: Date;
  customer: { id: string; name: string; company: string | null };
  job: {
    id: string;
    jobNumber: string;
    price: unknown;
    depositPaid: unknown;
    property: { addressLine1: string; postcode: string } | null;
  } | null;
};

const listInclude = {
  customer: { select: { id: true, name: true } },
  job: { select: { id: true, jobNumber: true } },
};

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
};

export async function listInvoices(filters: InvoiceListFilters = {}): Promise<InvoiceListItem[]> {
  const { from, to, customerId, status, q, sector } = filters;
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
    include: {
      customer: { select: { id: true, name: true, company: true } },
      job: {
        select: {
          id: true,
          jobNumber: true,
          price: true,
          depositPaid: true,
          property: { select: { addressLine1: true, postcode: true } },
        },
      },
    },
  });
  return row as InvoiceDetail | null;
}

export async function getInvoiceByJobId(jobId: string): Promise<InvoiceDetail | null> {
  const row = await db.invoice.findFirst({
    where: { jobId, deletedAt: null },
    include: {
      customer: { select: { id: true, name: true, company: true } },
      job: {
        select: {
          id: true,
          jobNumber: true,
          price: true,
          depositPaid: true,
          property: { select: { addressLine1: true, postcode: true } },
        },
      },
    },
  });
  return row as InvoiceDetail | null;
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

export async function restoreInvoice(id: string): Promise<void> {
  const invoice = await db.invoice.update({ where: { id }, data: { deletedAt: null, deletedById: null } });
  await db.timelineEvent.create({
    data: { customerId: invoice.customerId, type: "INVOICE_RESTORED", title: `Invoice ${invoice.invoiceNumber} restored` },
  });
}

export async function getInvoicePdfBuffer(invoice: InvoiceDetail): Promise<Buffer> {
  const data: InvoicePdfData = {
    invoiceNumber: invoice.invoiceNumber,
    jobNumber: invoice.job?.jobNumber ?? null,
    createdAt: invoice.createdAt,
    dueDate: invoice.dueDate,
    customerName: invoice.customer.name,
    customerCompany: invoice.customer.company,
    propertyAddress: invoice.job?.property ? `${invoice.job.property.addressLine1}, ${invoice.job.property.postcode}` : null,
    jobPrice: invoice.job ? Number(invoice.job.price) : Number(invoice.amount),
    depositPaid: invoice.job ? Number(invoice.job.depositPaid) : 0,
    subtotal: Number(invoice.subtotal),
    vatApplied: invoice.vatApplied,
    vatRatePercent: Number(invoice.vatRatePercent),
    vatAmount: Number(invoice.vatAmount),
    amount: Number(invoice.amount),
  };
  return renderInvoicePdfBuffer(data);
}
