"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { customerSchema, customerCreateSchema, changeCustomerSectorSchema, propertySchema } from "@/validators/customer";
import { workLogSchema } from "@/validators/work-log";
import { sendPortalLinkSchema } from "@/validators/portal";
import * as CustomerService from "@/services/customer.service";
import { recomputeDueDatesForCustomer } from "@/services/invoice.service";
import * as PropertyService from "@/services/property.service";
import * as PortalService from "@/services/portal.service";
import { requireAdmin, ForbiddenError } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import type { RecordActionResult } from "@/components/record-action-button";

export type FormState = { ok: boolean; message: string; errors?: Record<string, string> } | null;

function fieldErrors(e: import("zod").ZodError) {
  const errors: Record<string, string> = {};
  for (const issue of e.errors) errors[String(issue.path[0])] = issue.message;
  return errors;
}

export async function createCustomerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = customerCreateSchema.safeParse({
    name: formData.get("name"),
    company: formData.get("company") || undefined,
    phone: formData.get("phone") || undefined,
    email: formData.get("email") || undefined,
    notes: formData.get("notes") || undefined,
    marketingEmail: formData.get("marketingEmail") === "on",
    marketingSms: formData.get("marketingSms") === "on",
    poRequired: formData.get("poRequired") === "on",
    cisContractor: formData.get("cisContractor") === "on",
    sector: formData.get("sector") || "DOMESTIC",
  });
  if (!parsed.success) return { ok: false, message: "Please fix the errors below.", errors: fieldErrors(parsed.error) };

  const customer = await CustomerService.createCustomer(parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "customer", resourceId: customer.id, after: parsed.data, ip });
  revalidatePath("/customers");
  redirect(`/customers/${customer.id}`);
}

export async function updateCustomerAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = customerSchema.safeParse({
    name: formData.get("name"),
    company: formData.get("company") || undefined,
    phone: formData.get("phone") || undefined,
    email: formData.get("email") || undefined,
    notes: formData.get("notes") || undefined,
    marketingEmail: formData.get("marketingEmail") === "on",
    marketingSms: formData.get("marketingSms") === "on",
    poRequired: formData.get("poRequired") === "on",
    cisContractor: formData.get("cisContractor") === "on",
    paymentTermsDays: formData.get("paymentTermsDays") || null,
    paymentTermsEndOfMonth: formData.get("paymentTermsEndOfMonth") === "on",
    doNotChase: formData.get("doNotChase") === "on",
  });
  if (!parsed.success) return { ok: false, message: "Please fix the errors below.", errors: fieldErrors(parsed.error) };

  const before = await CustomerService.getCustomer(id);
  await CustomerService.updateCustomer(id, parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({
    userId,
    action: "UPDATE",
    resource: "customer",
    resourceId: id,
    before: before ? { name: before.name, company: before.company, phone: before.phone, email: before.email } : undefined,
    after: parsed.data,
    ip,
  });

  // Phase 2A, section 5 -- terms changed: recompute the due date on every
  // still-unsent invoice for this customer (resolveInvoiceDueDate is the
  // same function completion.service.ts uses at creation).
  let termsMessage = "";
  if (
    before &&
    (before.paymentTermsDays !== parsed.data.paymentTermsDays || before.paymentTermsEndOfMonth !== parsed.data.paymentTermsEndOfMonth)
  ) {
    const updated = await recomputeDueDatesForCustomer(id);
    if (updated > 0) termsMessage = ` -- due date updated on ${updated} unsent invoice${updated === 1 ? "" : "s"}`;
  }

  revalidatePath(`/customers/${id}`);
  revalidatePath("/invoices");
  return { ok: true, message: `Customer updated${termsMessage}` };
}

export type OpenRecordsState = { quotes: number; jobs: number } | null;

/** Backs the sector control's cascade-offer checkbox -- counts BEFORE the user commits to anything, so "also change N open quotes and jobs" shows a real number. */
export async function countOpenQuotesAndJobsAction(customerId: string): Promise<OpenRecordsState> {
  return CustomerService.countOpenQuotesAndJobs(customerId);
}

export type ChangeSectorState = { ok: boolean; message: string } | null;

/**
 * The customer detail page's Domestic/Commercial control. cascade (from
 * the "also change N open quotes and jobs" checkbox) applies the same
 * change to every currently-open quote/job too -- completed jobs and
 * issued invoices are never touched. Every change writes its own audit
 * entry; a cascade additionally logs how many quotes/jobs it touched.
 */
export async function changeCustomerSectorAction(customerId: string, _prev: ChangeSectorState, formData: FormData): Promise<ChangeSectorState> {
  const parsed = changeCustomerSectorSchema.safeParse({
    sector: formData.get("sector"),
    cascade: formData.get("cascade") === "on",
  });
  if (!parsed.success) return { ok: false, message: "Please pick Domestic or Commercial." };

  const result = await CustomerService.changeCustomerSector(customerId, parsed.data.sector, parsed.data.cascade);
  const { userId, ip } = await actorContext();
  await writeAudit({
    userId,
    action: "UPDATE",
    resource: "customer.sector",
    resourceId: customerId,
    before: { sector: result.previousSector },
    after: { sector: parsed.data.sector, cascadedQuotes: result.quotesChanged, cascadedJobs: result.jobsChanged },
    ip,
  });
  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
  if (result.quotesChanged > 0) revalidatePath("/quotes");
  if (result.jobsChanged > 0) {
    revalidatePath("/jobs");
    revalidatePath("/calendar");
    revalidatePath("/map");
  }

  const cascadeNote = parsed.data.cascade && (result.quotesChanged > 0 || result.jobsChanged > 0)
    ? ` (${result.quotesChanged} quote${result.quotesChanged === 1 ? "" : "s"}, ${result.jobsChanged} job${result.jobsChanged === 1 ? "" : "s"} updated too)`
    : "";
  return { ok: true, message: `Sector set to ${parsed.data.sector === "COMMERCIAL" ? "Commercial" : "Domestic"}${cascadeNote}.` };
}

export async function addPropertyAction(customerId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = propertySchema.safeParse({
    addressLine1: formData.get("addressLine1"),
    addressLine2: formData.get("addressLine2") || undefined,
    city: formData.get("city") || undefined,
    postcode: formData.get("postcode"),
    propertyType: formData.get("propertyType") || "RESIDENTIAL",
    notes: formData.get("notes") || undefined,
  });
  if (!parsed.success) return { ok: false, message: "Please fix the errors below.", errors: fieldErrors(parsed.error) };

  await CustomerService.addProperty(customerId, parsed.data);
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, message: "Property added" };
}

/**
 * Admin-only, server-enforced soft-delete — a property's work-log/materials
 * history is warranty-traceability data and is never touched here, only the
 * property's own visibility. See CustomerService.softDeleteProperty.
 */
export async function deletePropertyAction(customerId: string, propertyId: string): Promise<RecordActionResult> {
  try {
    const actor = await requireAdmin();
    await CustomerService.softDeleteProperty(propertyId, actor.id);
    const { ip } = await actorContext();
    await writeAudit({ userId: actor.id, action: "DELETE", resource: "property", resourceId: propertyId, ip });
    revalidatePath(`/customers/${customerId}`);
    revalidatePath("/customers");
    return { ok: true, message: "Deleted" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

/**
 * Admin-only, server-enforced soft-delete — hides the customer and, via the
 * customer.deletedAt filters on their queries, their jobs/quotes/invoices
 * from every normal list, calendar, map, search, and gallery view. None of
 * those related records are touched or destroyed; everything reappears on
 * restore. See CustomerService.softDeleteCustomer.
 */
export async function deleteCustomerAction(id: string): Promise<RecordActionResult> {
  try {
    const actor = await requireAdmin();
    const customer = await CustomerService.getCustomer(id);
    if (!customer) return { ok: false, message: "Customer not found." };

    await CustomerService.softDeleteCustomer(id, actor.id);
    const { ip } = await actorContext();
    await writeAudit({ userId: actor.id, action: "DELETE", resource: "customer", resourceId: id, before: { name: customer.name }, ip });
    revalidatePath("/customers");
    revalidatePath("/jobs");
    revalidatePath("/quotes");
    revalidatePath("/invoices");
    revalidatePath("/calendar");
    revalidatePath("/map");
    revalidatePath("/search");
    revalidatePath("/gallery");
    revalidatePath("/dashboard");
    revalidatePath("/settings/deleted");
    return { ok: true, message: "Deleted" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function addWorkLogAction(customerId: string, propertyId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = workLogSchema.safeParse({
    description: formData.get("description"),
    productId: formData.get("productId") || undefined,
    productText: formData.get("productText"),
    colour: formData.get("colour"),
    area: formData.get("area") || undefined,
    batchNumber: formData.get("batchNumber") || undefined,
    completedAt: formData.get("completedAt"),
  });
  if (!parsed.success) return { ok: false, message: "Please fix the errors below.", errors: fieldErrors(parsed.error) };

  await PropertyService.addWorkLogEntry(customerId, propertyId, parsed.data);
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, message: "Work log entry added" };
}

export async function deleteWorkLogAction(customerId: string, workLogId: string) {
  await PropertyService.deleteWorkLogEntry(workLogId);
  revalidatePath(`/customers/${customerId}`);
}

export async function setCustomerTagsAction(customerId: string, formData: FormData) {
  const tagIds = formData.getAll("tagIds").map(String);
  const { setCustomerTags } = await import("@/services/tag.service");
  await setCustomerTags(customerId, tagIds);
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
}

export type SendPortalLinkState = { ok: boolean; message: string; url?: string } | null;

export async function sendPortalLinkAction(customerId: string, _prev: SendPortalLinkState, formData: FormData): Promise<SendPortalLinkState> {
  const parsed = sendPortalLinkSchema.safeParse({ expiryDays: formData.get("expiryDays") || undefined });
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the expiry." };

  const result = await PortalService.sendPortalLinkToCustomer(customerId, parsed.data.expiryDays);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "portal.token", resourceId: customerId, after: { expiryDays: parsed.data.expiryDays }, ip });
  revalidatePath(`/customers/${customerId}`);
  return {
    ok: true,
    message: result.emailed ? "Portal link emailed to the customer." : "Email isn't configured yet — copy the link below to share it.",
    url: result.url,
  };
}

export async function revokePortalTokenAction(customerId: string, tokenId: string) {
  await PortalService.revokePortalToken(tokenId);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "REVOKE", resource: "portal.token", resourceId: tokenId, ip });
  revalidatePath(`/customers/${customerId}`);
}
