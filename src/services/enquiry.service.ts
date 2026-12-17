import { db } from "@/lib/db";
import { Prisma, type Sector } from "@prisma/client";
import { ORG_ID } from "@/lib/settings";
import { getFileUrl } from "@/lib/storage/supabase";
import { mapPropertyTypeToSector } from "@/lib/sector";
import { enquiryStageLabels, enquiryStages, type EnquiryFieldsInput, type PublicEnquiryInput } from "@/validators/enquiry";
import type { propertyTypes } from "@/validators/customer";
import { publicHeardToKind } from "@/lib/lead-source";
import { setCustomerFirstTouch, sourceIdForKind } from "@/services/lead-source.service";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { tenderCountdown, tenderIsUrgent, tenderDaysLeft } from "@/lib/tender-math";

/** Resolves stored file paths (the bucket is private) to viewable signed URLs, falling back to the raw path if signing fails so an image just breaks rather than the page crashing. */
async function resolveFileUrls<T extends { url: string; thumbnailUrl: string | null }>(files: T[]): Promise<T[]> {
  return Promise.all(
    files.map(async (f) => ({
      ...f,
      url: (await getFileUrl(f.url)) ?? f.url,
      thumbnailUrl: f.thumbnailUrl ? (await getFileUrl(f.thumbnailUrl)) ?? f.thumbnailUrl : null,
    }))
  );
}

// Explicit hand-written return types so included relations survive across
// the function boundary (see the Prisma typing note in customer.service.ts).
export type EnquiryCardItem = {
  id: string;
  name: string;
  company: string | null;
  postcode: string;
  sector: Sector;
  stage: string;
  priority: string;
  kanbanOrder: number;
  estimatedValue: unknown;
  createdAt: Date;
  assignedTo: { id: string; name: string } | null;
  files: Array<{ id: string; url: string; thumbnailUrl: string | null; kind: string }>;
  /** Phase 4A, section 2. */
  leadSource: { id: string; name: string; kind: string } | null;
  referralPartner: { id: string; name: string } | null;
  referrerName: string | null;  /** Phase 4B, section 4 -- tender fields (isTender false for ordinary enquiries). */
  isTender: boolean;
  tenderDueAt: Date | null;
  tenderSubmittedAt: Date | null;
  tenderReference: string | null;
  tenderPortal: string | null;
  /** Worked out on the server (UK dates) for the board badge; null when not a tender or no due date. */
  tender: { dueDate: string; dueTime: string; countdown: string; urgent: boolean; overdue: boolean; submitted: boolean } | null;
};

export type EnquiryDetail = {
  id: string;
  organisationId: string;
  customerId: string | null;
  propertyId: string | null;
  name: string;
  company: string | null;
  phone: string;
  email: string;
  addressText: string;
  postcode: string;
  propertyType: string;
  sector: Sector;
  workTypes: string[];
  description: string;
  preferredContact: string;
  preferredDate: Date | null;
  consentGiven: boolean;
  stage: string;
  priority: string;
  kanbanOrder: number;
  estimatedValue: unknown;
  assignedToId: string | null;
  assignedTo: { id: string; name: string } | null;
  files: Array<{ id: string; url: string; thumbnailUrl: string | null; kind: string; mimeType: string }>;
  aiAnalysis: {
    id: string;
    findings: unknown;
    jobSummary: string;
    estimatedWork: string;
    estimatedMetres: unknown;
    suggestedProducts: unknown;
    suggestedColours: string[];
    suggestedLabourHrs: unknown;
    quoteNotes: string | null;
    confidence: number;
    model: string;
    editedByUser: boolean;
    createdAt: Date;
  } | null;
  customer: { id: string; name: string } | null;
  /** Phase 4A, sections 2-3 -- where it came from (all null = "Unknown source"). */
  leadSourceId: string | null;
  leadSource: { id: string; name: string; kind: string } | null;
  referralPartnerId: string | null;
  referralPartner: { id: string; name: string; company: string | null } | null;
  referredByCustomerId: string | null;
  referredByCustomer: { id: string; name: string } | null;
  referrerName: string | null;
  /** Phase 4B, section 4 -- tender fields (isTender false for ordinary enquiries). */
  isTender: boolean;
  tenderDueAt: Date | null;
  tenderSubmittedAt: Date | null;
  tenderReference: string | null;
  tenderPortal: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type EnquirySourceInput = {
  leadSourceId: string | null;
  referralPartnerId: string | null;
  referredByCustomerId: string | null;
  referrerName: string | null;
};

export type CustomerMatch = { id: string; name: string; email: string | null; phone: string | null; company: string | null };
export type AssigneeOption = { id: string; name: string };

export async function listEnquiries(sector?: Sector, opts: { unknownSource?: boolean; tendersOnly?: boolean } = {}): Promise<EnquiryCardItem[]> {
  const rows = await db.enquiry.findMany({
    where: { organisationId: ORG_ID, ...(sector ? { sector } : {}), ...(opts.unknownSource ? { leadSourceId: null } : {}), ...(opts.tendersOnly ? { isTender: true } : {}) },
    include: {
      assignedTo: { select: { id: true, name: true } },
      files: { select: { id: true, url: true, thumbnailUrl: true, kind: true }, take: 4 },
      leadSource: { select: { id: true, name: true, kind: true } },
      referralPartner: { select: { id: true, name: true } },
    },
    orderBy: { kanbanOrder: "asc" },
  });
  const today = dateToUkWallTime(new Date()).date;
  const items = rows.map((r) => {
    let tender: EnquiryCardItem["tender"] = null;
    if (r.isTender && r.tenderDueAt) {
      const due = dateToUkWallTime(r.tenderDueAt);
      const submitted = r.tenderSubmittedAt != null;
      tender = { dueDate: due.date, dueTime: due.time, countdown: tenderCountdown(due.date, due.time, today, submitted), urgent: tenderIsUrgent(due.date, today, submitted), overdue: !submitted && tenderDaysLeft(due.date, today) < 0, submitted };
    }
    return { ...(r as Omit<EnquiryCardItem, "tender">), tender };
  });
  return Promise.all(items.map(async (item) => ({ ...item, files: await resolveFileUrls(item.files) })));
}

export async function getEnquiry(id: string): Promise<EnquiryDetail | null> {
  const row = await db.enquiry.findFirst({
    where: { id, organisationId: ORG_ID },
    include: {
      assignedTo: { select: { id: true, name: true } },
      files: { select: { id: true, url: true, thumbnailUrl: true, kind: true, mimeType: true }, orderBy: { createdAt: "asc" } },
      aiAnalysis: {
        select: {
          id: true,
          findings: true,
          jobSummary: true,
          estimatedWork: true,
          estimatedMetres: true,
          suggestedProducts: true,
          suggestedColours: true,
          suggestedLabourHrs: true,
          quoteNotes: true,
          confidence: true,
          model: true,
          editedByUser: true,
          createdAt: true,
        },
      },
      customer: { select: { id: true, name: true } },
      leadSource: { select: { id: true, name: true, kind: true } },
      referralPartner: { select: { id: true, name: true, company: true } },
      referredByCustomer: { select: { id: true, name: true } },
    },
  });
  if (!row) return null;
  const detail = row as EnquiryDetail;
  return { ...detail, files: await resolveFileUrls(detail.files) };
}

export async function createPublicEnquiry(data: PublicEnquiryInput): Promise<{ id: string }> {
  const kanbanOrder = await db.enquiry.count({ where: { organisationId: ORG_ID, stage: "NEW" } });
  // Phase 4A, section 2 -- "How did you hear about us?" mapped onto the
  // owner's lead sources; nothing chosen = the website form itself. A
  // tradesperson's name is stored as text only, never matched to a partner.
  const leadSourceId = await sourceIdForKind(publicHeardToKind(data.heardAbout)).catch(() => null);
  const referrerName = data.heardAbout === "TRADESPERSON" ? data.referrerName?.trim() || null : null;

  const enquiry = await db.enquiry.create({
    data: {
      organisationId: ORG_ID,
      name: data.name,
      company: data.company || null,
      phone: data.phone,
      email: data.email,
      addressText: data.addressText,
      postcode: data.postcode,
      propertyType: data.propertyType,
      // No customer linked yet at this point (the public form never shows
      // the word "sector") -- an OTHER property type falls back to
      // DOMESTIC, same as mapPropertyTypeToSector's own fallback.
      sector: mapPropertyTypeToSector(data.propertyType),
      workTypes: data.workTypes,
      description: data.description,
      preferredContact: data.preferredContact,
      preferredDate: data.preferredDate,
      consentGiven: data.consentGiven,
      stage: "NEW",
      kanbanOrder,
      leadSourceId,
      referrerName,
      files: {
        create: data.files.map((f) => ({
          organisationId: ORG_ID,
          kind: f.kind,
          url: f.url,
          thumbnailUrl: f.thumbnailUrl,
          mimeType: f.mimeType,
          sizeBytes: f.sizeBytes,
        })),
      },
    },
    select: { id: true },
  });

  return enquiry;
}

export async function moveEnquiry(id: string, toStage: (typeof enquiryStages)[number], toIndex: number): Promise<void> {
  const current = await db.enquiry.findUniqueOrThrow({ where: { id }, select: { stage: true, customerId: true } });

  const siblings = await db.enquiry.findMany({
    where: { organisationId: ORG_ID, stage: toStage, NOT: { id } },
    orderBy: { kanbanOrder: "asc" },
    select: { id: true },
  });
  const ids = siblings.map((s) => s.id);
  const clamped = Math.max(0, Math.min(toIndex, ids.length));
  ids.splice(clamped, 0, id);

  await db.$transaction(ids.map((rowId, i) => db.enquiry.update({ where: { id: rowId }, data: { stage: toStage, kanbanOrder: i } })));

  if (current.stage !== toStage && current.customerId) {
    await db.timelineEvent.create({
      data: {
        customerId: current.customerId,
        type: "ENQUIRY_STAGE_CHANGED",
        title: `Enquiry stage changed to ${enquiryStageLabels[toStage]}`,
      },
    });
  }
}

/**
 * Phase 4A, section 2 -- sets where an enquiry came from. A partner is only
 * kept with a REFERRAL_PARTNER source, a referring customer only with a
 * CUSTOMER_REFERRAL one. Gives a linked customer this as their first-touch
 * source when they have none. Returns the before/after for the audit log.
 */
export async function setEnquirySource(id: string, input: EnquirySourceInput): Promise<{ before: EnquirySourceInput; after: EnquirySourceInput }> {
  return db.$transaction(async (tx) => {
    const current = await tx.enquiry.findUniqueOrThrow({ where: { id }, select: { customerId: true, leadSourceId: true, referralPartnerId: true, referredByCustomerId: true, referrerName: true } });
    const source = input.leadSourceId ? await tx.leadSource.findFirst({ where: { id: input.leadSourceId, organisationId: ORG_ID }, select: { id: true, kind: true } }) : null;
    if (input.leadSourceId && !source) throw new Error("That lead source no longer exists.");
    const after: EnquirySourceInput = {
      leadSourceId: source?.id ?? null,
      referralPartnerId: source?.kind === "REFERRAL_PARTNER" ? input.referralPartnerId : null,
      referredByCustomerId: source?.kind === "CUSTOMER_REFERRAL" ? input.referredByCustomerId : null,
      referrerName: input.referrerName?.trim() || null,
    };
    if (after.referredByCustomerId && after.referredByCustomerId === current.customerId) throw new Error("A customer can't refer themselves.");
    // Phase 4B, section 4 -- the "Tender / portal" source switches tender mode on (never off: unticking is a person's call).
    await tx.enquiry.update({ where: { id }, data: { ...after, ...(source?.kind === "TENDER" ? { isTender: true } : {}) } });
    if (current.customerId) await setCustomerFirstTouch(current.customerId, after.leadSourceId, tx);
    const { customerId: _c, ...before } = current;
    void _c;
    return { before, after };
  });
}

export async function updateEnquiryFields(id: string, data: EnquiryFieldsInput) {
  return db.enquiry.update({
    where: { id },
    data: {
      priority: data.priority,
      assignedToId: data.assignedToId || null,
      estimatedValue: data.estimatedValue,
      sector: data.sector,
    },
  });
}

export async function findMatchingCustomers(email: string, phone: string): Promise<CustomerMatch[]> {
  const or: Array<Record<string, unknown>> = [];
  if (email) or.push({ email: { equals: email, mode: "insensitive" } });
  if (phone) or.push({ phone });
  if (or.length === 0) return [];

  const rows = await db.customer.findMany({
    where: { organisationId: ORG_ID, deletedAt: null, OR: or },
    select: { id: true, name: true, email: true, phone: true, company: true },
    take: 5,
  });
  return rows as CustomerMatch[];
}

async function findOrCreateProperty(
  tx: Prisma.TransactionClient,
  customerId: string,
  addressText: string,
  postcode: string,
  propertyType: (typeof propertyTypes)[number]
) {
  const existing = await tx.property.findFirst({
    where: { customerId, postcode: { equals: postcode, mode: "insensitive" }, deletedAt: null },
  });
  if (existing) return existing;

  const property = await tx.property.create({
    data: { customerId, addressLine1: addressText, postcode, propertyType },
  });
  await tx.timelineEvent.create({
    data: { customerId, type: "PROPERTY_ADDED", title: `Property added: ${addressText}, ${postcode}` },
  });
  return property;
}

/**
 * Locks the enquiry row for the rest of the enclosing transaction, so a
 * second convert/link call that lands while the first is still running
 * (double-click, slow connection) blocks on this SELECT until the first
 * commits, then sees customerId already set instead of racing it and
 * creating a second customer.
 */
async function lockEnquiryForConvert(tx: Prisma.TransactionClient, enquiryId: string) {
  const rows = await tx.$queryRaw<{ id: string; customerId: string | null }[]>`
    SELECT id, "customerId" FROM "Enquiry" WHERE id = ${enquiryId} FOR UPDATE
  `;
  return rows[0] ?? null;
}

export async function convertToNewCustomer(enquiryId: string): Promise<{ customerId: string; alreadyConverted: boolean }> {
  return db.$transaction(async (tx) => {
    const locked = await lockEnquiryForConvert(tx, enquiryId);
    if (!locked) throw new Error("Enquiry not found");
    if (locked.customerId) return { customerId: locked.customerId, alreadyConverted: true };

    const enquiry = await tx.enquiry.findUniqueOrThrow({ where: { id: enquiryId } });

    const customer = await tx.customer.create({
      data: {
        organisationId: ORG_ID,
        name: enquiry.name,
        company: enquiry.company,
        phone: enquiry.phone,
        email: enquiry.email,
        // The enquiry's own sector (already resolved from its property type
        // at creation) -- "created from an enquiry with a commercial type"
        // in the brief's new-customer-defaults rule.
        sector: enquiry.sector,
      },
    });
    await tx.timelineEvent.create({
      data: { customerId: customer.id, type: "CUSTOMER_CREATED", title: "Customer record created (converted from enquiry)" },
    });

    const property = await findOrCreateProperty(tx, customer.id, enquiry.addressText, enquiry.postcode, enquiry.propertyType);

    await tx.enquiry.update({ where: { id: enquiryId }, data: { customerId: customer.id, propertyId: property.id } });
    // Phase 4A, section 2 -- first-touch source from this, their first enquiry.
    await setCustomerFirstTouch(customer.id, enquiry.leadSourceId, tx);

    return { customerId: customer.id, alreadyConverted: false };
  });
}

export async function convertToExistingCustomer(enquiryId: string, customerId: string): Promise<{ customerId: string; alreadyConverted: boolean }> {
  return db.$transaction(async (tx) => {
    const locked = await lockEnquiryForConvert(tx, enquiryId);
    if (!locked) throw new Error("Enquiry not found");
    if (locked.customerId) return { customerId: locked.customerId, alreadyConverted: true };

    const enquiry = await tx.enquiry.findUniqueOrThrow({ where: { id: enquiryId } });

    const property = await findOrCreateProperty(tx, customerId, enquiry.addressText, enquiry.postcode, enquiry.propertyType);

    await tx.enquiry.update({ where: { id: enquiryId }, data: { customerId, propertyId: property.id } });
    await setCustomerFirstTouch(customerId, enquiry.leadSourceId, tx);
    await tx.timelineEvent.create({
      data: { customerId, type: "ENQUIRY_LINKED", title: `Enquiry linked: ${enquiry.description.slice(0, 80)}` },
    });

    return { customerId, alreadyConverted: false };
  });
}

export async function listAssigneeOptions(): Promise<AssigneeOption[]> {
  const rows = await db.user.findMany({
    where: { organisationId: ORG_ID, active: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows;
}
