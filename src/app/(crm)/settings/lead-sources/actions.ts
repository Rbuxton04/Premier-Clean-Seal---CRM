"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { leadSourceSchema, partnerQuietDaysSchema } from "@/validators/partner";
import { createLeadSource, getLeadSource, getPartnerQuietDays, moveLeadSource, setPartnerQuietDays, updateLeadSource } from "@/services/lead-source.service";

// Phase 4A, section 2 -- Settings -> Lead sources. Admin only, re-checked here.

export type LeadSourceActionResult = { ok: boolean; message: string };

async function guard(): Promise<boolean> {
  const user = await getCurrentUser();
  return Boolean(user && hasAnyRole(user, ["ADMIN"]));
}

function revalidate(): void {
  revalidatePath("/settings/lead-sources");
  revalidatePath("/enquiries");
}

export async function createLeadSourceAction(input: unknown): Promise<LeadSourceActionResult> {
  if (!(await guard())) return { ok: false, message: "Only an Admin can change lead sources." };
  const parsed = leadSourceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form." };
  const { id } = await createLeadSource(parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "leadSource", resourceId: id, after: parsed.data, ip });
  revalidate();
  return { ok: true, message: `"${parsed.data.name}" added` };
}

export async function updateLeadSourceAction(id: string, input: unknown): Promise<LeadSourceActionResult> {
  if (!(await guard())) return { ok: false, message: "Only an Admin can change lead sources." };
  const parsed = leadSourceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form." };
  const before = await getLeadSource(id);
  if (!before) return { ok: false, message: "That source no longer exists." };
  await updateLeadSource(id, parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "leadSource", resourceId: id, before: { name: before.name, kind: before.kind, active: before.active }, after: parsed.data, ip });
  revalidate();
  return { ok: true, message: "Saved" };
}

export async function moveLeadSourceAction(id: string, direction: "up" | "down"): Promise<LeadSourceActionResult> {
  if (!(await guard())) return { ok: false, message: "Only an Admin can change lead sources." };
  if (direction !== "up" && direction !== "down") return { ok: false, message: "Unknown direction." };
  await moveLeadSource(id, direction);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "leadSource.order", resourceId: id, after: { direction }, ip });
  revalidate();
  return { ok: true, message: "Moved" };
}

export async function savePartnerQuietDaysAction(value: unknown): Promise<LeadSourceActionResult> {
  if (!(await guard())) return { ok: false, message: "Only an Admin can change this." };
  const parsed = partnerQuietDaysSchema.safeParse(value);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Enter a number of days." };
  const before = await getPartnerQuietDays();
  await setPartnerQuietDays(parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "settings.partnerQuietDays", before: { partnerQuietDays: before }, after: { partnerQuietDays: parsed.data }, ip });
  revalidatePath("/settings/lead-sources");
  revalidatePath("/partners");
  return { ok: true, message: "Saved" };
}
