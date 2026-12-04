import type { Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import type { CustomerInput, CustomerCreateInput, PropertyInput } from "@/validators/customer";

// Hand-written detail type so the included relations (esp. tags) are always
// present in the signature, independent of Prisma's include inference across
// the function boundary — which can otherwise collapse to the base model.
export type CustomerWithDetail = {
  id: string;
  organisationId: string;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  marketingEmail: boolean;
  marketingSms: boolean;
  consentAt: Date | null;
  totalSpend: unknown;
  sector: Sector;
  poRequired: boolean;
  cisContractor: boolean;
  paymentTermsDays: number | null;
  paymentTermsEndOfMonth: boolean;
  doNotChase: boolean;
  /** Phase 2B, section 3. */
  xeroContactId: string | null;
  xeroContactName: string | null;
  /** Phase 4A, section 2 -- first-touch lead source. */
  leadSource: { id: string; name: string } | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  anonymisedAt: Date | null;
  properties: Array<{
    id: string; addressLine1: string; addressLine2: string | null;
    city: string | null; postcode: string; propertyType: string; notes: string | null;
    workLogEntries: Array<{
      id: string; description: string; productId: string | null; productText: string;
      colour: string; area: string | null; batchNumber: string | null; completedAt: Date;
      photos: Array<{ id: string; url: string; thumbnailUrl: string | null }>;
    }>;
  }>;
  tags: Array<{ id: string; name: string; colour: string }>;
  timeline: Array<{ id: string; type: string; title: string; createdAt: Date }>;
  communications: Array<{ id: string; direction: string; body: string; createdAt: Date }>;
  jobs: Array<{ id: string; jobNumber: string; status: string; createdAt: Date }>;
  _count: { jobs: number; quotes: number; enquiries: number };
};

export type CustomerListItem = {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  totalSpend: unknown;
  marketingEmail: boolean;
  marketingSms: boolean;
  sector: Sector;
  tags: Array<{ id: string; name: string; colour: string }>;
  _count: { properties: number; jobs: number };
};

export async function listCustomers(query?: string, tagIds?: string[], sector?: Sector): Promise<CustomerListItem[]> {
  const rows = await db.customer.findMany({
    where: {
      organisationId: ORG_ID,
      deletedAt: null,
      ...(sector ? { sector } : {}),
      ...(tagIds && tagIds.length > 0 ? { tags: { some: { id: { in: tagIds } } } } : {}),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { company: { contains: query, mode: "insensitive" } },
              { email: { contains: query, mode: "insensitive" } },
              { phone: { contains: query, mode: "insensitive" } },
              { tags: { some: { name: { contains: query, mode: "insensitive" } } } },
            ],
          }
        : {}),
    },
    include: {
      tags: true,
      _count: { select: { properties: { where: { deletedAt: null } }, jobs: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows as CustomerListItem[];
}

export async function getCustomer(id: string): Promise<CustomerWithDetail | null> {
  const customer = await db.customer.findFirst({
    where: { id, organisationId: ORG_ID, deletedAt: null },
    include: {
      properties: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        include: { workLogEntries: { orderBy: { completedAt: "desc" }, include: { photos: true } } },
      },
      tags: { orderBy: { name: "asc" } },
      timeline: { orderBy: { createdAt: "desc" }, take: 50 },
      communications: { orderBy: { createdAt: "desc" }, take: 50 },
      jobs: { orderBy: { createdAt: "desc" }, take: 20 },
      _count: { select: { jobs: true, quotes: true, enquiries: true } },
      leadSource: { select: { id: true, name: true } },
    },
  });
  return customer as CustomerWithDetail | null;
}

export async function createCustomer(data: CustomerCreateInput) {
  const customer = await db.customer.create({
    data: {
      organisationId: ORG_ID,
      name: data.name,
      company: data.company || null,
      phone: data.phone || null,
      email: data.email || null,
      notes: data.notes || null,
      marketingEmail: data.marketingEmail,
      marketingSms: data.marketingSms,
      consentAt: data.marketingEmail || data.marketingSms ? new Date() : null,
      sector: data.sector,
      poRequired: data.poRequired,
      cisContractor: data.cisContractor,
      paymentTermsDays: data.paymentTermsDays,
      paymentTermsEndOfMonth: data.paymentTermsEndOfMonth,
      doNotChase: data.doNotChase,
    },
  });
  await db.timelineEvent.create({
    data: { customerId: customer.id, type: "CUSTOMER_CREATED", title: "Customer record created" },
  });
  return customer;
}

export async function updateCustomer(id: string, data: CustomerInput) {
  return db.customer.update({
    where: { id },
    data: {
      name: data.name,
      company: data.company || null,
      phone: data.phone || null,
      email: data.email || null,
      notes: data.notes || null,
      marketingEmail: data.marketingEmail,
      marketingSms: data.marketingSms,
      poRequired: data.poRequired,
      cisContractor: data.cisContractor,
      paymentTermsDays: data.paymentTermsDays,
      paymentTermsEndOfMonth: data.paymentTermsEndOfMonth,
      doNotChase: data.doNotChase,
    },
  });
}

/**
 * Soft-delete: hides the customer everywhere (every deletedAt: null query
 * above, plus the job/quote/invoice/calendar/map/search/gallery queries that
 * filter on customer.deletedAt) without touching their properties, jobs,
 * quotes, invoices, or warranties, none of which cascade. Any still-scheduled
 * marketing reminder is cancelled immediately, rather than waiting for the
 * daily send job to discover the customer is gone, so a deleted customer can
 * never be marketed to in the meantime. Callers are responsible for the
 * admin-only check; this function trusts its caller, same convention as
 * JobService.softDeleteJob.
 */
export async function softDeleteCustomer(id: string, userId: string | null): Promise<void> {
  await db.customer.update({ where: { id }, data: { deletedAt: new Date(), deletedById: userId } });
  await db.marketingReminder.updateMany({ where: { customerId: id, status: "SCHEDULED" }, data: { status: "CANCELLED" } });
  const actor = userId ? await db.user.findUnique({ where: { id: userId }, select: { name: true } }) : null;
  await db.timelineEvent.create({
    data: { customerId: id, type: "CUSTOMER_DELETED", title: `Customer deleted${actor ? ` by ${actor.name}` : ""}` },
  });
}

export async function restoreCustomer(id: string): Promise<void> {
  await db.customer.update({ where: { id }, data: { deletedAt: null, deletedById: null } });
  await db.timelineEvent.create({ data: { customerId: id, type: "CUSTOMER_RESTORED", title: "Customer restored" } });
}

/** Consent centre toggle — opt-out takes effect immediately (no confirmation delay). */
export async function setMarketingConsent(id: string, marketingEmail: boolean, marketingSms: boolean) {
  return db.customer.update({
    where: { id },
    data: { marketingEmail, marketingSms, consentAt: marketingEmail || marketingSms ? new Date() : null },
  });
}

// ---------------------------------------------------------------------------
// Sector (Sector Phase 1) -- a customer's sector is only the DEFAULT for
// new records; an existing quote/job/invoice keeps whatever sector it was
// given and is never silently recomputed off its customer.
// ---------------------------------------------------------------------------

export type OpenRecordsCount = { quotes: number; jobs: number };

/** "Open" here (and in changeCustomerSector's cascade below) means not soft-deleted and not in a closed/terminal state -- REJECTED for a quote, COMPLETED/CANCELLED for a job. Shown before the user confirms the cascade offer. */
export async function countOpenQuotesAndJobs(customerId: string): Promise<OpenRecordsCount> {
  const [quotes, jobs] = await Promise.all([
    db.quote.count({ where: { customerId, deletedAt: null, status: { not: "REJECTED" } } }),
    db.job.count({ where: { customerId, deletedAt: null, status: { notIn: ["COMPLETED", "CANCELLED"] } } }),
  ]);
  return { quotes, jobs };
}

export type ChangeSectorResult = { previousSector: Sector; quotesChanged: number; jobsChanged: number };

/**
 * Changes a customer's own sector. cascade additionally applies the same
 * new sector to every currently-open quote and job (see
 * countOpenQuotesAndJobs for "open") -- completed jobs and issued
 * invoices are never touched, per the brief. Returns counts so the caller
 * can audit-log exactly what changed.
 */
export async function changeCustomerSector(customerId: string, newSector: Sector, cascade: boolean): Promise<ChangeSectorResult> {
  const current = await db.customer.findUniqueOrThrow({ where: { id: customerId }, select: { sector: true } });
  await db.customer.update({ where: { id: customerId }, data: { sector: newSector } });

  let quotesChanged = 0;
  let jobsChanged = 0;
  if (cascade && current.sector !== newSector) {
    const quoteResult = await db.quote.updateMany({
      where: { customerId, deletedAt: null, status: { not: "REJECTED" } },
      data: { sector: newSector },
    });
    quotesChanged = quoteResult.count;
    const jobResult = await db.job.updateMany({
      where: { customerId, deletedAt: null, status: { notIn: ["COMPLETED", "CANCELLED"] } },
      data: { sector: newSector },
    });
    jobsChanged = jobResult.count;
  }

  return { previousSector: current.sector, quotesChanged, jobsChanged };
}

export async function addProperty(customerId: string, data: PropertyInput) {
  const property = await db.property.create({ data: { customerId, ...data, addressLine2: data.addressLine2 || null, city: data.city || null, notes: data.notes || null } });
  await db.timelineEvent.create({
    data: { customerId, type: "PROPERTY_ADDED", title: `Property added: ${data.addressLine1}, ${data.postcode}` },
  });
  return property;
}

/**
 * Soft-delete: hides the property everywhere (it stops matching every
 * deletedAt: null query above) without touching its work-log entries,
 * materials history, or any job/enquiry that references it — none of which
 * cascade. Callers are responsible for the admin-only check; this function
 * trusts its caller, same convention as JobService.softDeleteJob.
 */
export async function softDeleteProperty(id: string, userId: string | null): Promise<void> {
  const property = await db.property.update({
    where: { id },
    data: { deletedAt: new Date(), deletedById: userId },
  });
  const actor = userId ? await db.user.findUnique({ where: { id: userId }, select: { name: true } }) : null;
  await db.timelineEvent.create({
    data: {
      customerId: property.customerId,
      type: "PROPERTY_DELETED",
      title: `Property deleted: ${property.addressLine1}, ${property.postcode}${actor ? ` by ${actor.name}` : ""}`,
    },
  });
}

export async function restoreProperty(id: string): Promise<void> {
  const property = await db.property.update({ where: { id }, data: { deletedAt: null, deletedById: null } });
  await db.timelineEvent.create({
    data: { customerId: property.customerId, type: "PROPERTY_RESTORED", title: `Property restored: ${property.addressLine1}, ${property.postcode}` },
  });
}
