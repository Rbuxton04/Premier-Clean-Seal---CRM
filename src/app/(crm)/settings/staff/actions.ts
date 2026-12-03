"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { updateUserRolesSchema } from "@/validators/staff";
import { requireAdmin, ForbiddenError } from "@/lib/permissions";
import { writeAudit } from "@/lib/audit";
import { getUser, updateUserRoles, setUserActive } from "@/services/user.service";
import { setUserOperative } from "@/services/crew.service";

export type StaffFormState = { ok: boolean; message: string } | null;

export async function updateUserRolesAction(userId: string, _prev: StaffFormState, formData: FormData): Promise<StaffFormState> {
  const parsed = updateUserRolesSchema.safeParse({ roles: formData.getAll("roles") });
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Pick at least one role." };

  try {
    const actor = await requireAdmin();
    const before = await getUser(userId);
    if (!before) return { ok: false, message: "Staff member not found." };

    await updateUserRoles(userId, parsed.data.roles);
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      resource: "user.roles",
      resourceId: userId,
      before: { roles: before.roles },
      after: { roles: parsed.data.roles },
      ip: headers().get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });

    revalidatePath("/settings/staff");
    return { ok: true, message: "Roles updated." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function setUserActiveAction(userId: string, active: boolean): Promise<void> {
  const actor = await requireAdmin();
  const before = await getUser(userId);
  if (!before) return;

  await setUserActive(userId, active);
  await writeAudit({
    userId: actor.id,
    action: active ? "ACTIVATE" : "DEACTIVATE",
    resource: "user.active",
    resourceId: userId,
    before: { active: before.active },
    after: { active },
    ip: headers().get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
  });

  revalidatePath("/settings/staff");
}

/** Phase 3 -- "Works on the tools": who counts for scheduling and utilisation. */
export async function setUserOperativeAction(userId: string, isOperative: boolean): Promise<StaffFormState> {
  try {
    const actor = await requireAdmin();
    const before = await getUser(userId);
    if (!before) return { ok: false, message: "Staff member not found." };
    await setUserOperative(userId, Boolean(isOperative));
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      resource: "user.isOperative",
      resourceId: userId,
      before: { isOperative: before.isOperative },
      after: { isOperative: Boolean(isOperative) },
      ip: headers().get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });
    revalidatePath("/settings/staff");
    revalidatePath("/calendar");
    return { ok: true, message: isOperative ? "Works on the tools" : "Not on the tools" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}
