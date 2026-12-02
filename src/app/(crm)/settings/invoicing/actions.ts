"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { hasAnyRole } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { writeAudit, actorContext } from "@/lib/audit";

// Phase 2A, sections 2, 4 and 5 -- one schema/action for the whole
// Invoicing settings page rather than one per section.
const utrSchema = z
  .string()
  .nullable()
  .refine((v) => v == null || /^\d{10}$/.test(v.replace(/\s/g, "")), "UTR must be 10 digits (spaces allowed)");

const invoicingSettingsSchema = z.object({
  dayRatePerOperativeGbp: z.coerce.number().positive().nullable(),
  minMetresPerOperative: z.coerce.number().int().min(1).max(1000),
  legalName: z.string().max(200).nullable(),
  companyNumber: z.string().max(50).nullable(),
  registeredOffice: z.string().max(300).nullable(),
  utr: utrSchema,
  cisStatus: z.enum(["NOT_REGISTERED", "STANDARD", "GROSS"]).nullable(),
  reverseChargeWording: z.string().max(500).nullable(),
});

export type SaveInvoicingSettingsState = { ok: boolean; message: string } | null;

export async function saveInvoicingSettingsAction(_prev: SaveInvoicingSettingsState, formData: FormData): Promise<SaveInvoicingSettingsState> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) {
    return { ok: false, message: "Only Admin or Office can change these." };
  }

  function textOrNull(key: string): string | null {
    const v = String(formData.get(key) ?? "").trim();
    return v === "" ? null : v;
  }

  const dayRateRaw = String(formData.get("dayRatePerOperativeGbp") ?? "").trim();
  const parsed = invoicingSettingsSchema.safeParse({
    dayRatePerOperativeGbp: dayRateRaw === "" ? null : dayRateRaw,
    minMetresPerOperative: formData.get("minMetresPerOperative"),
    legalName: textOrNull("legalName"),
    companyNumber: textOrNull("companyNumber"),
    registeredOffice: textOrNull("registeredOffice"),
    utr: textOrNull("utr"),
    cisStatus: textOrNull("cisStatus"),
    reverseChargeWording: textOrNull("reverseChargeWording"),
  });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };
  }

  const before = await db.organisation.findUnique({
    where: { id: ORG_ID },
    select: {
      dayRatePerOperativeGbp: true, minMetresPerOperative: true,
      legalName: true, companyNumber: true, registeredOffice: true, utr: true, cisStatus: true, reverseChargeWording: true,
    },
  });
  await db.organisation.update({ where: { id: ORG_ID }, data: parsed.data });

  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "organisation.invoicing", resourceId: ORG_ID, before, after: parsed.data, ip });

  revalidatePath("/settings/invoicing");
  return { ok: true, message: "Invoicing settings saved" };
}
