"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { ukToday } from "@/services/follow-up.service";
import {
  bulkHotelProspectsSchema, convertToEnquirySchema, logActivitySchema, newProspectSchema, prospectContactSchema, prospectSchema, ruleFollowUpSchema, stageChangeSchema,
} from "@/validators/prospect";
import {
  addProspectContact, bulkAddHotelProspects, changeProspectStage, convertProspectToEnquiry, createOutreachFollowUp, createProspect, deleteProspect,
  eraseProspectContact, getProspect, getProspectContact, logProspectActivity, updateProspect, updateProspectContact, type LogActivityOutcome,
} from "@/services/prospect.service";

// Phase 4B -- commercial outreach mutations (prospects:create/update/delete,
// re-checked here; Admin always passes). None of these contacts a prospect:
// the CRM never sends outreach email itself in this phase.

export type OutreachActionResult = { ok: boolean; message: string; id?: string };

async function guard(action: "create" | "update" | "delete") {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "prospects", action))) return null;
  return user;
}

const firstError = (e: z.ZodError) => e.errors[0]?.message ?? "Please check the form.";

function revalidateProspect(id?: string) {
  revalidatePath("/outreach");
  if (id) revalidatePath(`/outreach/${id}`);
  revalidatePath("/follow-ups");
  revalidatePath("/dashboard");
}

async function exists(id: string): Promise<boolean> {
  return (await db.prospect.count({ where: { id, organisationId: ORG_ID, deletedAt: null } })) > 0;
}

export async function createProspectAction(input: unknown): Promise<OutreachActionResult & { existing?: boolean }> {
  const user = await guard("create");
  if (!user) return { ok: false, message: "You can't add prospects." };
  const parsed = newProspectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const { id, existing } = await createProspect(parsed.data, user.id);
  if (existing) return { ok: true, existing: true, id, message: "This hotel is already a prospect." };
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "prospect", resourceId: id, after: parsed.data, ip });
  revalidateProspect(id);
  if (parsed.data.hotelPropertyId) revalidatePath(`/properties/${parsed.data.hotelPropertyId}`);
  return { ok: true, id, message: "Prospect added" };
}

export async function updateProspectAction(id: string, input: unknown): Promise<OutreachActionResult> {
  if (!(await guard("update"))) return { ok: false, message: "You can't change prospects." };
  const parsed = prospectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const before = await getProspect(id);
  if (!before) return { ok: false, message: "Prospect not found." };
  await updateProspect(id, parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({
    userId, action: "UPDATE", resource: "prospect", resourceId: id,
    before: { name: before.name, type: before.type, town: before.town, region: before.region, postcode: before.postcode, website: before.website, estimatedAnnualValue: before.estimatedAnnualValue, rooms: before.rooms, source: before.source, ownerId: before.ownerId },
    after: parsed.data, ip,
  });
  revalidateProspect(id);
  return { ok: true, message: "Saved" };
}

export async function deleteProspectAction(id: string): Promise<OutreachActionResult> {
  if (!(await guard("delete"))) return { ok: false, message: "Only Admin or Office can delete prospects." };
  const before = await getProspect(id);
  if (!before) return { ok: false, message: "Prospect not found." };
  await deleteProspect(id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "DELETE", resource: "prospect", resourceId: id, before: { name: before.name, stage: before.stage }, ip });
  revalidateProspect();
  return { ok: true, message: "Deleted" };
}

// ----- Contacts -------------------------------------------------------------

export async function addProspectContactAction(prospectId: string, input: unknown): Promise<OutreachActionResult> {
  if (!(await guard("update"))) return { ok: false, message: "You can't change prospects." };
  const parsed = prospectContactSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  if (!(await exists(prospectId))) return { ok: false, message: "Prospect not found." };
  const { id } = await addProspectContact(prospectId, parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "prospect.contact", resourceId: id, after: { prospectId, name: parsed.data.name, role: parsed.data.role }, ip });
  revalidateProspect(prospectId);
  return { ok: true, id, message: "Contact added" };
}

export async function updateProspectContactAction(contactId: string, input: unknown): Promise<OutreachActionResult> {
  if (!(await guard("update"))) return { ok: false, message: "You can't change prospects." };
  const parsed = prospectContactSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const before = await getProspectContact(contactId);
  if (!before) return { ok: false, message: "Contact not found." };
  await updateProspectContact(contactId, parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "prospect.contact", resourceId: contactId, before: { name: before.name, role: before.role }, after: { name: parsed.data.name, role: parsed.data.role }, ip });
  revalidateProspect(before.prospectId);
  return { ok: true, message: "Saved" };
}

/** "Delete contact": really removes the person's details (GDPR erase), keeping the activity history's shape. */
export async function eraseProspectContactAction(contactId: string): Promise<OutreachActionResult> {
  if (!(await guard("update"))) return { ok: false, message: "You can't change prospects." };
  const res = await eraseProspectContact(contactId);
  if (!res) return { ok: false, message: "Contact not found." };
  const { userId, ip } = await actorContext();
  // No personal data in the audit entry -- that is the point of the erase.
  await writeAudit({ userId, action: "DELETE", resource: "prospect.contact", resourceId: contactId, after: { prospectId: res.prospectId, erased: true }, ip });
  revalidateProspect(res.prospectId);
  return { ok: true, message: "Contact deleted and their details erased" };
}

// ----- Activities and stages -----------------------------------------------

export async function logProspectActivityAction(prospectId: string, input: unknown): Promise<{ ok: false; message: string } | ({ ok: true; message: string } & LogActivityOutcome)> {
  const user = await guard("update");
  if (!user) return { ok: false, message: "You can't log outreach." };
  const parsed = logActivitySchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  if (parsed.data.occurredOn && parsed.data.occurredOn > ukToday()) return { ok: false, message: "That date is in the future -- log it once it has happened." };
  if (!(await exists(prospectId))) return { ok: false, message: "Prospect not found." };
  const res = await logProspectActivity(prospectId, parsed.data, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "prospect.activity", resourceId: res.activityId, after: { prospectId, kind: parsed.data.kind, outcome: parsed.data.outcome, followUpId: res.followUp?.id ?? null, appliedStage: res.appliedStage }, ip });
  revalidateProspect(prospectId);
  return { ok: true, message: "Logged", ...res };
}

export async function createOutreachFollowUpAction(prospectId: string, input: unknown): Promise<OutreachActionResult> {
  const user = await guard("update");
  if (!user) return { ok: false, message: "You can't add outreach follow-ups." };
  const parsed = ruleFollowUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  if (!(await exists(prospectId))) return { ok: false, message: "Prospect not found." };
  const { id } = await createOutreachFollowUp(prospectId, parsed.data, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "followUp", resourceId: id, after: { prospectId, ...parsed.data, source: "OUTREACH" }, ip });
  revalidateProspect(prospectId);
  return { ok: true, id, message: `Follow-up added for ${new Date(`${parsed.data.dueDate}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}` };
}

export async function changeProspectStageAction(prospectId: string, input: unknown): Promise<OutreachActionResult> {
  const user = await guard("update");
  if (!user) return { ok: false, message: "You can't change prospects." };
  const parsed = stageChangeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  if (!(await exists(prospectId))) return { ok: false, message: "Prospect not found." };
  if (parsed.data.customerId && !(await db.customer.count({ where: { id: parsed.data.customerId, organisationId: ORG_ID, deletedAt: null } }))) return { ok: false, message: "That customer no longer exists." };
  const res = await changeProspectStage(prospectId, parsed.data, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "prospect.stage", resourceId: prospectId, before: { stage: res.from }, after: { stage: res.to, notNowUntil: parsed.data.notNowUntil, lostReason: parsed.data.lostReason, customerId: parsed.data.customerId }, ip });
  revalidateProspect(prospectId);
  return { ok: true, message: "Moved" };
}

export async function convertProspectToEnquiryAction(prospectId: string, input: unknown): Promise<OutreachActionResult & { customerId?: string }> {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "prospects", "update")) || !(await can(user.roles, "customers", "create"))) return { ok: false, message: "You can't create enquiries from prospects." };
  const parsed = convertToEnquirySchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  if (!(await exists(prospectId))) return { ok: false, message: "Prospect not found." };
  const res = await convertProspectToEnquiry(prospectId, parsed.data, user.id);
  if (!res.duplicate) {
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "CREATE", resource: "enquiry", resourceId: res.enquiryId, after: { fromProspectId: prospectId, customerId: res.customerId, createdCustomer: res.createdCustomer, siteVisitDate: parsed.data.siteVisitDate }, ip });
  }
  revalidateProspect(prospectId);
  revalidatePath("/enquiries");
  revalidatePath(`/customers/${res.customerId}`);
  return { ok: true, id: res.enquiryId, customerId: res.customerId, message: "Enquiry created" };
}

export async function bulkAddHotelProspectsAction(input: unknown): Promise<OutreachActionResult & { created?: number; skipped?: number }> {
  const user = await guard("create");
  if (!user) return { ok: false, message: "You can't add prospects." };
  const parsed = bulkHotelProspectsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const res = await bulkAddHotelProspects(parsed.data.hotelPropertyIds, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "prospect.bulkHotels", resourceId: null, after: { requested: parsed.data.hotelPropertyIds.length, created: res.created, prospectIds: res.ids }, ip });
  revalidateProspect();
  revalidatePath("/properties");
  return { ok: true, created: res.created, skipped: res.skipped, message: `${res.created} prospect${res.created === 1 ? "" : "s"} added${res.skipped ? `, ${res.skipped} skipped (already a prospect or a customer)` : ""}` };
}
