"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { defaultOutreachTemplates, normaliseOutreachTemplates } from "@/lib/outreach-templates";
import { outreachSettingsSchema } from "@/validators/prospect";
import { getOutreachSettings, saveOutreachSettings } from "@/services/prospect.service";

export type OutreachSettingsResult = { ok: boolean; message: string };

/** Phase 4B, section 3 -- Settings -> Outreach. Admin/Office, re-checked here. */
export async function saveOutreachSettingsAction(input: unknown): Promise<OutreachSettingsResult> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) return { ok: false, message: "Only Admin or Office can change these." };
  const parsed = outreachSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the settings and try again." };
  // Normalising gives every template a unique key; an empty list means "use the starter templates".
  const templates = parsed.data.templates.length ? normaliseOutreachTemplates(parsed.data.templates) : defaultOutreachTemplates;
  const before = await getOutreachSettings();
  await saveOutreachSettings({ callAfterDays: parsed.data.callAfterDays, templates, targets: parsed.data.targets });
  const { userId, ip } = await actorContext();
  await writeAudit({
    userId, action: "UPDATE", resource: "organisation.outreach", resourceId: null,
    before: { callAfterDays: before.callAfterDays, templates: before.templates.map((t) => t.name), targets: before.targets },
    after: { callAfterDays: parsed.data.callAfterDays, templates: templates.map((t) => t.name), targets: parsed.data.targets },
    ip,
  });
  revalidatePath("/settings/outreach");
  revalidatePath("/outreach", "layout");
  revalidatePath("/");
  return { ok: true, message: "Outreach settings saved" };
}
