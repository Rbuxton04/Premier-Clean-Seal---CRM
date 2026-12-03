"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { hasAnyRole } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { writeAudit, actorContext } from "@/lib/audit";
import { sectors } from "@/lib/sector";
import { updateChaserSettings } from "@/services/sector-defaults.service";

// Phase 2A, sections 2, 4 and 5 -- one schema/action for the whole
// Invoicing settings page rather than one per section.
const utrSchema = z
  .string()
  .nullable()
  .refine((v) => v == null || /^\d{10}$/.test(v.replace(/\s/g, "")), "UTR must be 10 digits (spaces allowed)");

const sortCodeSchema = z.string().nullable().refine((v) => v == null || /^\d{6}$/.test(v.replace(/[\s-]/g, "")), "Sort code must be 6 digits");
const accountNumberSchema = z.string().nullable().refine((v) => v == null || /^\d{8}$/.test(v.replace(/\s/g, "")), "Account number must be 8 digits");

const invoicingSettingsSchema = z.object({
  dayRatePerOperativeGbp: z.coerce.number().positive().nullable(),
  minMetresPerOperative: z.coerce.number().int().min(1).max(1000),
  legalName: z.string().max(200).nullable(),
  companyNumber: z.string().max(50).nullable(),
  registeredOffice: z.string().max(300).nullable(),
  utr: utrSchema,
  cisStatus: z.enum(["NOT_REGISTERED", "STANDARD", "GROSS"]).nullable(),
  reverseChargeWording: z.string().max(500).nullable(),
  bankAccountName: z.string().max(200).nullable(),
  bankSortCode: sortCodeSchema,
  bankAccountNumber: accountNumberSchema,
  paymentInstructions: z.string().max(500).nullable(),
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
    bankAccountName: textOrNull("bankAccountName"),
    bankSortCode: textOrNull("bankSortCode"),
    bankAccountNumber: textOrNull("bankAccountNumber"),
    paymentInstructions: textOrNull("paymentInstructions"),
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

// ---------------------------------------------------------------------------
// Phase 2A, section 5 -- overdue reminders, per sector.
// ---------------------------------------------------------------------------

const chaserStepSchema = z.object({
  offsetDays: z.coerce.number().int().min(-60).max(90),
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(4000),
});
const chaserStepsSchema = z.array(chaserStepSchema).max(10);

export type SaveChaserSettingsState = { ok: boolean; message: string } | null;

export async function saveChaserSettingsAction(sector: string, _prev: SaveChaserSettingsState, formData: FormData): Promise<SaveChaserSettingsState> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) {
    return { ok: false, message: "Only Admin or Office can change these." };
  }
  if (!sectors.includes(sector as (typeof sectors)[number])) {
    return { ok: false, message: "Unknown sector." };
  }

  let steps: unknown;
  try {
    steps = JSON.parse(String(formData.get("stepsJson") || "[]"));
  } catch {
    return { ok: false, message: "Could not read the steps -- try again." };
  }
  const parsedSteps = chaserStepsSchema.safeParse(steps);
  if (!parsedSteps.success) {
    return { ok: false, message: parsedSteps.error.errors[0]?.message ?? "Check the steps and try again." };
  }
  // Each step's own offset must be unique within the list -- it's the
  // identifier InvoiceReminder history is keyed by.
  const offsets = parsedSteps.data.map((s) => s.offsetDays);
  if (new Set(offsets).size !== offsets.length) {
    return { ok: false, message: "Each step needs its own day offset -- no two steps can share one." };
  }

  const enabled = formData.get("chasersEnabled") === "on";
  await updateChaserSettings(sector as (typeof sectors)[number], enabled, parsedSteps.data);

  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "sectorDefaults.chasers", resourceId: sector, after: { enabled, steps: parsedSteps.data }, ip });

  revalidatePath("/settings/invoicing");
  return { ok: true, message: `${sector === "DOMESTIC" ? "Domestic" : "Commercial"} reminders saved` };
}
