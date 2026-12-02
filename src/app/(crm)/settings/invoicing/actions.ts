"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { hasAnyRole } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { writeAudit, actorContext } from "@/lib/audit";

// Phase 2A, section 2 -- day rate. Later sections (4, 5) add more fields to
// this same schema/action rather than creating separate Settings pages.
const invoicingSettingsSchema = z.object({
  dayRatePerOperativeGbp: z.coerce.number().positive().nullable(),
  minMetresPerOperative: z.coerce.number().int().min(1).max(1000),
});

export type SaveInvoicingSettingsState = { ok: boolean; message: string } | null;

export async function saveInvoicingSettingsAction(_prev: SaveInvoicingSettingsState, formData: FormData): Promise<SaveInvoicingSettingsState> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) {
    return { ok: false, message: "Only Admin or Office can change these." };
  }

  const dayRateRaw = String(formData.get("dayRatePerOperativeGbp") ?? "").trim();
  const parsed = invoicingSettingsSchema.safeParse({
    dayRatePerOperativeGbp: dayRateRaw === "" ? null : dayRateRaw,
    minMetresPerOperative: formData.get("minMetresPerOperative"),
  });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };
  }

  const before = await db.organisation.findUnique({ where: { id: ORG_ID }, select: { dayRatePerOperativeGbp: true, minMetresPerOperative: true } });
  await db.organisation.update({ where: { id: ORG_ID }, data: parsed.data });

  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "organisation.invoicing", resourceId: ORG_ID, before, after: parsed.data, ip });

  revalidatePath("/settings/invoicing");
  return { ok: true, message: "Invoicing settings saved" };
}
