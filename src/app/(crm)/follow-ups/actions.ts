"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { can, hasAnyRole, seesAllFollowUps } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { completeFollowUpSchema, editFollowUpSchema, followUpSchema, snoozeFollowUpSchema } from "@/validators/follow-up";
import {
  completeFollowUp, createFollowUp, deleteFollowUp, getFollowUp, reopenFollowUp, snoozeFollowUp, updateFollowUp, type FollowUpItem,
} from "@/services/follow-up.service";
import { refreshProspectNextAction } from "@/services/prospect.service";

// Phase 4A, section 1 -- every follow-up mutation. Desk roles manage
// everyone's; technician-only users can only act on their own.

export type FollowUpActionResult = { ok: boolean; message: string };

async function revalidateFor(item: { customerId?: string | null; enquiryId?: string | null; quoteId?: string | null; jobId?: string | null; referralPartnerId?: string | null; prospectId?: string | null }): Promise<void> {
  revalidatePath("/follow-ups");
  revalidatePath("/dashboard");
  revalidatePath("/my-day");
  if (item.customerId) revalidatePath(`/customers/${item.customerId}`);
  if (item.enquiryId) revalidatePath(`/enquiries/${item.enquiryId}`);
  if (item.quoteId) revalidatePath(`/quotes/${item.quoteId}`);
  if (item.jobId) revalidatePath(`/jobs/${item.jobId}`);
  if (item.referralPartnerId) revalidatePath(`/partners/${item.referralPartnerId}`);
  // Phase 4B -- a prospect's next action date follows its earliest open follow-up.
  if (item.prospectId) {
    await refreshProspectNextAction(item.prospectId);
    revalidatePath("/outreach");
    revalidatePath(`/outreach/${item.prospectId}`);
  }
}

async function loadForChange(id: string): Promise<{ user: CurrentUser; item: FollowUpItem } | FollowUpActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in." };
  if (!(await can(user.roles, "followUps", "update"))) return { ok: false, message: "You can't change follow-ups." };
  const item = await getFollowUp(id);
  if (!item) return { ok: false, message: "Follow-up not found." };
  if (item.assignedToId !== user.id && !(seesAllFollowUps(user) && hasAnyRole(user, ["ADMIN", "OFFICE", "ESTIMATOR", "SALES"]))) {
    return { ok: false, message: "That follow-up is assigned to someone else." };
  }
  return { user, item };
}

export async function createFollowUpAction(input: unknown): Promise<FollowUpActionResult> {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "followUps", "create"))) return { ok: false, message: "You can't add follow-ups." };
  const parsed = followUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the form." };
  const { id } = await createFollowUp({ ...parsed.data, source: "MANUAL" }, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "followUp", resourceId: id, after: parsed.data, ip });
  await revalidateFor(parsed.data);
  return { ok: true, message: "Follow-up added" };
}

export async function editFollowUpAction(id: string, input: unknown): Promise<FollowUpActionResult> {
  const loaded = await loadForChange(id);
  if ("ok" in loaded) return loaded;
  const parsed = editFollowUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the form." };
  await updateFollowUp(id, parsed.data);
  const { userId, ip } = await actorContext();
  const { item } = loaded;
  await writeAudit({
    userId, action: "UPDATE", resource: "followUp", resourceId: id,
    before: { dueDate: item.dueDate, kind: item.kind, title: item.title, note: item.note, assignedToId: item.assignedToId }, after: parsed.data, ip,
  });
  await revalidateFor(item);
  return { ok: true, message: "Saved" };
}

export async function completeFollowUpAction(input: unknown): Promise<FollowUpActionResult> {
  const parsed = completeFollowUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Please check the outcome note." };
  const loaded = await loadForChange(parsed.data.id);
  if ("ok" in loaded) return loaded;
  await completeFollowUp(parsed.data.id, loaded.user.id, parsed.data.outcome);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "COMPLETE", resource: "followUp", resourceId: parsed.data.id, after: { outcome: parsed.data.outcome }, ip });
  await revalidateFor(loaded.item);
  return { ok: true, message: "Done" };
}

export async function reopenFollowUpAction(id: string): Promise<FollowUpActionResult> {
  const loaded = await loadForChange(id);
  if ("ok" in loaded) return loaded;
  await reopenFollowUp(id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "REOPEN", resource: "followUp", resourceId: id, ip });
  await revalidateFor(loaded.item);
  return { ok: true, message: "Reopened" };
}

export async function snoozeFollowUpAction(input: unknown): Promise<FollowUpActionResult> {
  const parsed = snoozeFollowUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Choose a date." };
  const loaded = await loadForChange(parsed.data.id);
  if ("ok" in loaded) return loaded;
  const { from, to } = await snoozeFollowUp(parsed.data.id, parsed.data.to);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "SNOOZE", resource: "followUp", resourceId: parsed.data.id, before: { dueDate: from }, after: { dueDate: to }, ip });
  await revalidateFor(loaded.item);
  return { ok: true, message: `Snoozed to ${new Date(`${to}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}` };
}

export async function deleteFollowUpAction(id: string): Promise<FollowUpActionResult> {
  const loaded = await loadForChange(id);
  if ("ok" in loaded) return loaded;
  if (!(await can(loaded.user.roles, "followUps", "delete")) && loaded.item.assignedToId !== loaded.user.id) {
    return { ok: false, message: "Only Admin or Office can delete other people's follow-ups." };
  }
  await deleteFollowUp(id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "DELETE", resource: "followUp", resourceId: id, before: { title: loaded.item.title, dueDate: loaded.item.dueDate }, ip });
  await revalidateFor(loaded.item);
  return { ok: true, message: "Deleted" };
}
