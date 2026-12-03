"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { absenceSchema } from "@/validators/crew";
import { createAbsence, deleteAbsence, getAbsence, isActiveOperative } from "@/services/crew.service";
import type { RecordActionResult } from "@/components/record-action-button";

export type AbsenceFormState = { ok: boolean; message: string } | null;

function revalidateCrewViews(): void {
  revalidatePath("/days-off");
  revalidatePath("/calendar");
  revalidatePath("/my-day");
  revalidatePath("/dashboard");
}

/**
 * Phase 3, section 1.4 -- Admin/Office record anyone's days off; an operative
 * can add their own holiday only. Enforced here, not by the form.
 */
export async function createAbsenceAction(_prev: AbsenceFormState, formData: FormData): Promise<AbsenceFormState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in." };
  const manager = hasAnyRole(user, ["ADMIN", "OFFICE"]);

  const parsed = absenceSchema.safeParse({
    userId: manager ? formData.get("userId") : user.id,
    startDate: formData.get("startDate"),
    endDate: formData.get("endDate") || formData.get("startDate"),
    kind: manager ? formData.get("kind") : "HOLIDAY",
    note: String(formData.get("note") ?? "").trim() || undefined,
  });
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };
  if (!manager && !user.isOperative) return { ok: false, message: "Only Admin, Office or operatives can record days off." };
  if (!(await isActiveOperative(parsed.data.userId))) return { ok: false, message: "That person isn't an active operative (Settings -> Staff -> Works on the tools)." };

  const { id } = await createAbsence({ ...parsed.data, note: parsed.data.note ?? null, createdById: user.id });
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "staffAbsence", resourceId: id, after: { forUserId: parsed.data.userId, startDate: parsed.data.startDate, endDate: parsed.data.endDate, kind: parsed.data.kind }, ip });
  revalidateCrewViews();
  return { ok: true, message: "Saved" };
}

export async function deleteAbsenceAction(id: string): Promise<RecordActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in." };
  const absence = await getAbsence(String(id));
  if (!absence) return { ok: false, message: "Not found." };
  const manager = hasAnyRole(user, ["ADMIN", "OFFICE"]);
  if (!manager && !(absence.userId === user.id && absence.kind === "HOLIDAY")) {
    return { ok: false, message: "You can only remove your own holidays." };
  }
  await deleteAbsence(absence.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "DELETE", resource: "staffAbsence", resourceId: absence.id, before: { forUserId: absence.userId, kind: absence.kind }, ip });
  revalidateCrewViews();
  return { ok: true, message: "Removed" };
}
