"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { reviewSettingsSchema } from "@/validators/review";
import { getReviewSettings, saveReviewSettings, sendReviewTestEmail } from "@/services/review-request.service";

export type ReviewSettingsResult = { ok: boolean; message: string };

/** Phase 4A, section 5 -- Admin/Office, re-checked here. */
export async function saveReviewSettingsAction(input: unknown): Promise<ReviewSettingsResult> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) return { ok: false, message: "Only Admin or Office can change these." };
  const parsed = reviewSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };
  const before = await getReviewSettings();
  await saveReviewSettings(parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({
    userId, action: "UPDATE", resource: "settings.reviews",
    before: { reviewLink: before.reviewLink, delayDays: before.delayDays, reminderEnabled: before.reminderEnabled, domestic: before.sectors.DOMESTIC.enabled, commercial: before.sectors.COMMERCIAL.enabled },
    after: { reviewLink: parsed.data.reviewLink, delayDays: parsed.data.delayDays, reminderEnabled: parsed.data.reminderEnabled, domestic: parsed.data.domestic, commercial: parsed.data.commercial, smsTemplate: Boolean(parsed.data.smsBody) },
    ip,
  });
  revalidatePath("/settings/reviews");
  revalidatePath("/settings/security");
  return { ok: true, message: "Saved" };
}

export async function sendReviewTestAction(): Promise<ReviewSettingsResult> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) return { ok: false, message: "Only Admin or Office can do this." };
  return sendReviewTestEmail(user.email, user.name);
}
