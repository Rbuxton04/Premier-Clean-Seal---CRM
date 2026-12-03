import type { JobStatus, Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { nextDocumentNumber } from "@/lib/numbering";
import { mapPropertyTypeToSector } from "@/lib/sector";
import type { JobFormInput, JobUpdateInput } from "@/validators/job";
import { addBookings, assignedToUserWhere, ensureBookingsFromLegacySchedule, unscheduleJob } from "@/services/booking.service";
import { DEFAULT_START_TIME } from "@/lib/crew-booking";

// Explicit hand-written return types — see the Prisma typing note in
// customer.service.ts.
export type JobListItem = {
  id: string;
  jobNumber: string;
  status: string;
  scheduledStart: Date | null;
  price: unknown;
  paymentStatus: string;
  sector: Sector;
  customer: { id: string; name: string };
  property: { id: string; postcode: string } | null;
  technician: { id: string; name: string } | null;
};

export type JobDetail = {
  id: string;
  organisationId: string;
  jobNumber: string;
  status: string;
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  price: unknown;
  depositPaid: unknown;
  balanceDue: unknown;
  paymentStatus: string;
  sector: Sector;
  notes: string | null;
  internalNotes: string | null;
  completionNotes: string | null;
  metresInstalled: unknown;
  customerSignature: string | null;
  satisfactionRating: number | null;
  isExternal: boolean | null;
  customerId: string;
  technicianId: string | null;
  propertyId: string | null;
  quoteId: string | null;
  /** Phase 2A, section 3 -- defaults from the quote's customerReference at conversion; editable afterwards. */
  poNumber: string | null;
  customer: { id: string; name: string; email: string | null; phone: string | null; poRequired: boolean };
  property: { id: string; addressLine1: string; postcode: string } | null;
  technician: { id: string; name: string } | null;
  quote: { id: string; quoteNumber: string } | null;
  materials: Array<{
    id: string;
    batchNumber: string | null;
    applicationArea: string;
    quantityUsed: unknown;
    unit: string;
    cost: unknown;
    product: { manufacturer: string; name: string; colour: string };
  }>;
  files: Array<{ id: string; kind: string; category: string | null; url: string; thumbnailUrl: string | null }>;
  warranty: { id: string; startDate: Date; endDate: Date; coverage: string; certificateUrl: string | null } | null;
  invoice: { id: string; invoiceNumber: string; amount: unknown; status: string; dueDate: Date; pdfUrl: string | null } | null;
  createdAt: Date;
  updatedAt: Date;
};

export type TechnicianOption = { id: string; name: string };

export type CustomerForJobPicker = {
  id: string;
  name: string;
  company: string | null;
  sector: Sector;
  properties: Array<{ id: string; addressLine1: string; postcode: string; propertyType: string }>;
};

export type CalendarJobItem = {
  id: string;
  jobNumber: string;
  status: string;
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
  technicianId: string | null;
  price: unknown;
  isExternal: boolean | null;
  sector: Sector;
  customer: { id: string; name: string };
  property: { id: string; postcode: string; latitude: number | null; longitude: number | null } | null;
};

const jobListInclude = {
  customer: { select: { id: true, name: true } },
  property: { select: { id: true, postcode: true, latitude: true, longitude: true } },
  technician: { select: { id: true, name: true } },
};

/** technicianId filters to jobs "assigned to" that user: the lead, or booked on any day (Phase 3). */
export async function listJobs(status?: string, technicianId?: string, sector?: Sector): Promise<JobListItem[]> {
  const rows = await db.job.findMany({
    where: {
      organisationId: ORG_ID,
      deletedAt: null,
      customer: { deletedAt: null },
      ...(status ? { status: status as JobStatus } : {}),
      ...(technicianId ? assignedToUserWhere(technicianId) : {}),
      ...(sector ? { sector } : {}),
    },
    include: jobListInclude,
    orderBy: { createdAt: "desc" },
  });
  return rows as JobListItem[];
}

export async function getJob(id: string): Promise<JobDetail | null> {
  const row = await db.job.findFirst({
    where: { id, organisationId: ORG_ID, deletedAt: null, customer: { deletedAt: null } },
    include: {
      customer: { select: { id: true, name: true, email: true, phone: true, poRequired: true } },
      property: { select: { id: true, addressLine1: true, postcode: true } },
      technician: { select: { id: true, name: true } },
      quote: { select: { id: true, quoteNumber: true } },
      materials: { include: { product: { select: { manufacturer: true, name: true, colour: true } } } },
      files: { select: { id: true, kind: true, category: true, url: true, thumbnailUrl: true }, orderBy: { createdAt: "asc" } },
      warranty: { select: { id: true, startDate: true, endDate: true, coverage: true, certificateUrl: true } },
      invoice: { select: { id: true, invoiceNumber: true, amount: true, status: true, dueDate: true, pdfUrl: true } },
    },
  });
  return row as JobDetail | null;
}

// Phase 3 -- the schedulable workers are the active operatives ("Works on
// the tools" on Settings -> Staff), whatever their roles: the directors are
// ADMIN but do jobs. Backfilled from the TECHNICIAN role.
export async function listTechnicians(): Promise<TechnicianOption[]> {
  return db.user.findMany({
    where: { organisationId: ORG_ID, active: true, isOperative: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

export async function listCustomersForJobPicker(): Promise<CustomerForJobPicker[]> {
  return db.customer.findMany({
    where: { organisationId: ORG_ID, deletedAt: null },
    select: {
      id: true, name: true, company: true, sector: true,
      properties: { where: { deletedAt: null }, select: { id: true, addressLine1: true, postcode: true, propertyType: true } },
    },
    orderBy: { name: "asc" },
  });
}

export async function listCalendarData(
  weekStart: Date,
  weekEnd: Date,
  sector?: Sector
): Promise<{ technicians: TechnicianOption[]; scheduled: CalendarJobItem[]; unscheduled: CalendarJobItem[] }> {
  const [technicians, scheduled, unscheduled] = await Promise.all([
    listTechnicians(),
    db.job.findMany({
      where: {
        organisationId: ORG_ID, deletedAt: null, customer: { deletedAt: null },
        scheduledStart: { gte: weekStart, lt: weekEnd }, ...(sector ? { sector } : {}),
      },
      include: jobListInclude,
      orderBy: { scheduledStart: "asc" },
    }),
    db.job.findMany({
      where: {
        organisationId: ORG_ID, deletedAt: null, customer: { deletedAt: null },
        bookings: { none: {} }, status: { notIn: ["COMPLETED", "CANCELLED"] }, ...(sector ? { sector } : {}),
      },
      include: jobListInclude,
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return { technicians, scheduled: scheduled as CalendarJobItem[], unscheduled: unscheduled as CalendarJobItem[] };
}

/** The property's type (mapped), else the customer's sector directly -- see the schema comment on Job.sector. Shared by createJob's fallback and anywhere else that needs the same "no quote, no room visits" default. */
async function resolveJobSectorFromPropertyOrCustomer(customerId: string, propertyId: string | null | undefined): Promise<Sector> {
  const customer = await db.customer.findUniqueOrThrow({ where: { id: customerId }, select: { sector: true } });
  if (!propertyId) return customer.sector;
  const property = await db.property.findUnique({ where: { id: propertyId }, select: { propertyType: true } });
  if (!property) return customer.sector;
  return mapPropertyTypeToSector(property.propertyType, customer.sector);
}

export async function createJob(data: JobFormInput): Promise<{ id: string }> {
  const jobNumber = await nextDocumentNumber(ORG_ID, "job");
  const price = data.price;
  const depositPaid = data.depositPaid ?? 0;
  const sector = data.sector ?? (await resolveJobSectorFromPropertyOrCustomer(data.customerId, data.propertyId));

  const job = await db.job.create({
    data: {
      organisationId: ORG_ID,
      jobNumber,
      customerId: data.customerId,
      propertyId: data.propertyId || null,
      technicianId: data.technicianId || null,
      sector,
      status: "BOOKED",
      // Set from the booking below (syncJobFromBookings), not the raw date.
      scheduledStart: null,
      price,
      depositPaid,
      balanceDue: +(price - depositPaid).toFixed(2),
      paymentStatus: depositPaid > 0 ? "DEPOSIT_PAID" : "UNPAID",
      notes: data.notes || null,
      poNumber: data.poNumber || null,
    },
  });

  // Phase 3: a start date on the new-job form books that day (the lead, else TBC).
  if (data.scheduledStart) {
    // The form sends a plain date ("YYYY-MM-DD", parsed as UTC midnight): book that day at the default start time.
    const date = data.scheduledStart.toISOString().slice(0, 10);
    await addBookings(job.id, [{ date, userId: data.technicianId || null, startTime: DEFAULT_START_TIME }]);
  }

  await db.timelineEvent.create({
    data: { customerId: data.customerId, type: "JOB_CREATED", title: `Job ${jobNumber} created` },
  });

  return { id: job.id };
}

export async function updateJob(id: string, data: JobUpdateInput): Promise<void> {
  const current = await db.job.findUniqueOrThrow({ where: { id } });
  const price = data.price ?? Number(current.price);
  const depositPaid = data.depositPaid ?? Number(current.depositPaid);
  const balanceDue = +(price - depositPaid).toFixed(2);

  await db.job.update({
    where: { id },
    data: {
      // Phase 3: technicianId (the lead) and scheduledStart/End are no
      // longer edited here -- they follow the job's bookings (Crew & days
      // panel / calendar) via syncJobFromBookings in booking.service.ts.
      status: data.status,
      price,
      depositPaid,
      balanceDue,
      notes: data.notes,
      internalNotes: data.internalNotes,
      isExternal: data.isExternal,
      sector: data.sector,
      poNumber: data.poNumber,
    },
  });

  const events: string[] = [];
  if (data.status && data.status !== current.status) {
    events.push(`Job ${current.jobNumber} status changed to ${data.status}`);
  }
  for (const title of events) {
    await db.timelineEvent.create({ data: { customerId: current.customerId, type: "JOB_UPDATED", title } });
  }
}

/**
 * Legacy single-slot scheduling (pre-Phase 3 calendar drag): replaces the
 * job's bookings with one day for one operative (null = TBC), or clears
 * them when dateISO is null. Kept for any caller that still thinks in
 * "one technician, one day"; the calendar now works per booking.
 */
export async function scheduleJob(jobId: string, technicianId: string | null, dateISO: string | null): Promise<void> {
  const current = await db.job.findUniqueOrThrow({ where: { id: jobId }, select: { customerId: true, jobNumber: true } });
  if (!dateISO) {
    await unscheduleJob(jobId);
    await db.timelineEvent.create({
      data: { customerId: current.customerId, type: "JOB_UNSCHEDULED", title: `Job ${current.jobNumber} moved back to unscheduled` },
    });
    return;
  }
  const date = dateISO.slice(0, 10);
  await db.jobBooking.deleteMany({ where: { jobId } });
  await addBookings(jobId, [{ date, userId: technicianId }]); // syncs; a named operative becomes the lead
  const tech = technicianId ? await db.user.findUnique({ where: { id: technicianId }, select: { name: true } }) : null;
  await db.timelineEvent.create({
    data: {
      customerId: current.customerId,
      type: "JOB_SCHEDULED",
      title: `Job ${current.jobNumber} scheduled for ${new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB")}${tech ? ` with ${tech.name}` : ""}`,
    },
  });
}

/**
 * Soft-delete: hides the job everywhere (it stops matching every
 * deletedAt: null query above) without touching its customer, quote, or
 * invoice — none of which cascade. Callers are responsible for the
 * admin-only check; this function trusts its caller.
 */
export async function softDeleteJob(id: string, userId: string | null): Promise<void> {
  const job = await db.job.update({
    where: { id },
    data: { deletedAt: new Date(), deletedById: userId },
  });
  const actor = userId ? await db.user.findUnique({ where: { id: userId }, select: { name: true } }) : null;
  await db.timelineEvent.create({
    data: {
      customerId: job.customerId,
      jobId: job.id,
      type: "JOB_DELETED",
      title: `Job ${job.jobNumber} deleted${actor ? ` by ${actor.name}` : ""}`,
    },
  });
}

export async function restoreJob(id: string): Promise<void> {
  const job = await db.job.update({ where: { id }, data: { deletedAt: null, deletedById: null } });
  // Bookings survive a soft delete, so this only fills in for a job deleted before it had any.
  await ensureBookingsFromLegacySchedule(id);
  await db.timelineEvent.create({
    data: { customerId: job.customerId, jobId: job.id, type: "JOB_RESTORED", title: `Job ${job.jobNumber} restored` },
  });
}

export type ConvertToJobResult = { jobId: string; created: boolean };

/** Converts an APPROVED quote into a job. Idempotent — a quote already
 * converted just returns the existing job rather than creating a second one. */
export async function convertQuoteToJob(quoteId: string): Promise<ConvertToJobResult> {
  const quote = await db.quote.findUniqueOrThrow({
    where: { id: quoteId },
    include: { job: { select: { id: true } }, enquiry: { select: { propertyId: true } } },
  });

  if (quote.job) return { jobId: quote.job.id, created: false };
  if (quote.status !== "APPROVED") throw new Error("Only approved quotes can be converted to a job.");

  const jobNumber = await nextDocumentNumber(ORG_ID, "job");
  const price = Number(quote.total);

  const job = await db.job.create({
    data: {
      organisationId: ORG_ID,
      jobNumber,
      customerId: quote.customerId,
      propertyId: quote.enquiry?.propertyId ?? null,
      quoteId: quote.id,
      sector: quote.sector,
      status: "BOOKED",
      price,
      // Deposit collection is a Stripe stub (M4) — nothing has actually been
      // received yet, so don't imply payment here.
      depositPaid: 0,
      balanceDue: price,
      paymentStatus: "UNPAID",
      poNumber: quote.customerReference,
    },
  });

  await db.timelineEvent.create({
    data: { customerId: quote.customerId, type: "JOB_CREATED", title: `Job ${jobNumber} created from quote ${quote.quoteNumber}` },
  });

  return { jobId: job.id, created: true };
}
