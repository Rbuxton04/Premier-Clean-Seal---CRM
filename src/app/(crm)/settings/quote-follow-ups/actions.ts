"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { sectors, type Sector } from "@/lib/sector";
import { quoteFollowUpStepsSchema } from "@/validators/quote";
import { getSectorDefault, updateQuoteFollowUpSteps } from "@/services/sector-defaults.service";

export type QuoteFollowUpSettingsResult = { ok: boolean; message: string };

/** Phase 4A, section 4 -- Admin/Office, re-checked here (same as overdue reminders). */
export async function saveQuoteFollowUpStepsAction(sector: string, steps: unknown): Promise<QuoteFollowUpSettingsResult> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) return { ok: false, message: "Only Admin or Office can change these." };
  if (!sectors.includes(sector as Sector)) return { ok: false, message: "Unknown sector." };
  const parsed = quoteFollowUpStepsSchema.safeParse(steps);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the steps and try again." };
  const kinds = [...parsed.data].sort((a, b) => a.step - b.step).map((s) => s.kind).join(",");
  if (kinds !== "CALL,EMAIL,EMAIL") return { ok: false, message: "Step 1 is the call reminder; steps 2 and 3 are emails." };
  const before = await getSectorDefault(sector as Sector);
  await updateQuoteFollowUpSteps(sector as Sector, parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "sectorDefaults.quoteFollowUps", resourceId: sector, before: { steps: before.quoteFollowUpSteps }, after: { steps: parsed.data }, ip });
  revalidatePath("/settings/quote-follow-ups");
  return { ok: true, message: `${sector === "DOMESTIC" ? "Domestic" : "Commercial"} quote follow-ups saved` };
}
