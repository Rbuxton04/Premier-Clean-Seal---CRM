"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { partnerActivitySchema, partnerSchema, quickPartnerSchema } from "@/validators/partner";
import { createPartner, deletePartner, getPartner, logPartnerActivity, updatePartner } from "@/services/partner.service";
import { setEnquirySource } from "@/services/enquiry.service";
import { sourceIdForKind } from "@/services/lead-source.service";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";

// Phase 4A, section 3 -- referral partner mutations (partners:create/update/
// delete, re-checked here; Admin always passes).

export type PartnerActionResult = { ok: boolean; message: string; id?: string };

async function guard(action: "create" | "update" | "delete") {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "partners", action))) return null;
  return user;
}

export async function createPartnerAction(input: unknown): Promise<PartnerActionResult> {
  if (!(await guard("create"))) return { ok: false, message: "You can't add partners." };
  const parsed = partnerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the form." };
  const { id } = await createPartner(parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "partner", resourceId: id, after: parsed.data, ip });
  revalidatePath("/partners");
  return { ok: true, message: "Partner added", id };
}

/** "Add new partner" from the enquiry's Source panel: saves the partner (ACTIVE) and returns its id for the picker. */
export async function quickCreatePartnerAction(input: unknown): Promise<PartnerActionResult> {
  if (!(await guard("create"))) return { ok: false, message: "You can't add partners." };
  const parsed = quickPartnerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the form." };
  const data = { ...parsed.data, email: null, area: null, notes: null, status: "ACTIVE" as const, customerId: null };
  const { id } = await createPartner(data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "partner", resourceId: id, after: data, ip });
  revalidatePath("/partners");
  return { ok: true, message: "Partner added", id };
}

export async function updatePartnerAction(id: string, input: unknown): Promise<PartnerActionResult> {
  if (!(await guard("update"))) return { ok: false, message: "You can't change partners." };
  const parsed = partnerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the form." };
  const before = await getPartner(id);
  if (!before) return { ok: false, message: "Partner not found." };
  await updatePartner(id, parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({
    userId, action: "UPDATE", resource: "partner", resourceId: id,
    before: { name: before.name, company: before.company, trade: before.trade, phone: before.phone, email: before.email, area: before.area, notes: before.notes, status: before.status, customerId: before.customer?.id ?? null },
    after: parsed.data, ip,
  });
  revalidatePath("/partners");
  revalidatePath(`/partners/${id}`);
  return { ok: true, message: "Saved" };
}

export async function deletePartnerAction(id: string): Promise<PartnerActionResult> {
  if (!(await guard("delete"))) return { ok: false, message: "Only Admin or Office can delete partners." };
  const before = await getPartner(id);
  if (!before) return { ok: false, message: "Partner not found." };
  await deletePartner(id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "DELETE", resource: "partner", resourceId: id, before: { name: before.name }, ip });
  revalidatePath("/partners");
  return { ok: true, message: "Deleted" };
}

export async function logPartnerActivityAction(partnerId: string, input: unknown): Promise<PartnerActionResult> {
  const user = await guard("update");
  if (!user) return { ok: false, message: "You can't log contact with partners." };
  const parsed = partnerActivitySchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the note." };
  const exists = await db.referralPartner.count({ where: { id: partnerId, organisationId: ORG_ID, deletedAt: null } });
  if (!exists) return { ok: false, message: "Partner not found." };
  const { id } = await logPartnerActivity(partnerId, parsed.data, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "partner.activity", resourceId: id, after: { partnerId, ...parsed.data }, ip });
  revalidatePath(`/partners/${partnerId}`);
  return { ok: true, message: "Logged" };
}

/** Links an enquiry (e.g. one whose public-form tradesperson name matches) to this partner, as a trade referral. */
export async function linkEnquiryToPartnerAction(partnerId: string, enquiryId: string): Promise<PartnerActionResult> {
  if (!(await guard("update"))) return { ok: false, message: "You can't link enquiries to partners." };
  const enquiry = await db.enquiry.findFirst({ where: { id: enquiryId, organisationId: ORG_ID }, select: { referrerName: true } });
  if (!enquiry) return { ok: false, message: "Enquiry not found." };
  const leadSourceId = await sourceIdForKind("REFERRAL_PARTNER");
  if (!leadSourceId) return { ok: false, message: "There's no active 'trade referral' lead source -- add one in Settings -> Lead sources." };
  const { before, after } = await setEnquirySource(enquiryId, { leadSourceId, referralPartnerId: partnerId, referredByCustomerId: null, referrerName: enquiry.referrerName });
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "enquiry.source", resourceId: enquiryId, before, after, ip });
  revalidatePath(`/partners/${partnerId}`);
  revalidatePath(`/enquiries/${enquiryId}`);
  revalidatePath("/enquiries");
  return { ok: true, message: "Linked" };
}
