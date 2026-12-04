"use server";

import { revalidatePath } from "next/cache";
import { hasAnyRole } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { writeAudit, actorContext } from "@/lib/audit";
import { crewSettingsSchema } from "@/validators/crew";
import { getCrewSettings, saveCrewSettings } from "@/services/crew.service";
import { refreshBankHolidays } from "@/services/bank-holiday.service";
import type { RecordActionResult } from "@/components/record-action-button";

export type SaveCrewSettingsState = { ok: boolean; message: string } | null;

/** Phase 3, section 1.2 -- Admin/Office only, re-checked here. */
export async function saveCrewSettingsAction(_prev: SaveCrewSettingsState, formData: FormData): Promise<SaveCrewSettingsState> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) return { ok: false, message: "Only Admin or Office can change these." };

  const parsed = crewSettingsSchema.safeParse({
    workingWeekdays: formData.getAll("workingWeekdays"),
    workingDayHours: formData.get("workingDayHours"),
    countBankHolidays: formData.get("countBankHolidays") === "on",
    planMetresPerManDay: String(formData.get("planMetresPerManDay") ?? "").trim() || null,
    planBathroomsPerManDay: String(formData.get("planBathroomsPerManDay") ?? "").trim() || null,
  });
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };

  const before = await getCrewSettings();
  await saveCrewSettings(parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({
    userId, action: "UPDATE", resource: "settings.crew",
    before: { workingWeekdays: before.workingWeekdays, workingDayHours: before.workingDayHours, countBankHolidays: before.countBankHolidays, planMetresPerManDay: before.planMetresPerManDay, planBathroomsPerManDay: before.planBathroomsPerManDay },
    after: parsed.data, ip,
  });
  revalidatePath("/settings/crew");
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
  return { ok: true, message: "Saved" };
}

export async function refreshBankHolidaysAction(): Promise<RecordActionResult> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) return { ok: false, message: "Only Admin or Office can do this." };
  const r = await refreshBankHolidays();
  revalidatePath("/settings/crew");
  revalidatePath("/calendar");
  return r.error ? { ok: false, message: `Couldn't fetch from GOV.UK: ${r.error}` } : { ok: true, message: `Updated -- ${r.events.length} dates` };
}
