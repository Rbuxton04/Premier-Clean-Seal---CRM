"use server";

import { revalidatePath } from "next/cache";
import type { Sector } from "@prisma/client";
import { sectors } from "@/lib/sector";
import { sectorDefaultsSchema } from "@/validators/sector-defaults";
import { getSectorDefault, updateSectorDefaults } from "@/services/sector-defaults.service";
import { hasAnyRole } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";

export type SaveSectorDefaultsState = { ok: boolean; message: string } | null;

function emptyToNull(value: FormDataEntryValue | null): string | null {
  if (value == null) return null;
  const str = String(value).trim();
  return str === "" ? null : str;
}

export async function saveSectorDefaultsAction(
  _prev: SaveSectorDefaultsState,
  formData: FormData
): Promise<SaveSectorDefaultsState> {
  // "Admin/Office only" (Sector Phase 1, section 5) -- settings:update
  // covers the general Settings form above, which has no such guard today;
  // this one is deliberately stricter since the brief asks for it by name.
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) {
    return { ok: false, message: "Only Admin or Office can change these." };
  }

  const sectorRaw = String(formData.get("sector") ?? "");
  if (!sectors.includes(sectorRaw as Sector)) {
    return { ok: false, message: "Unknown sector." };
  }
  const sector = sectorRaw as Sector;

  const depositRaw = emptyToNull(formData.get("depositPercent"));
  const warrantyRaw = emptyToNull(formData.get("warrantyMonths"));
  const reminderRaw = emptyToNull(formData.get("reminderMonths"));

  const parsed = sectorDefaultsSchema.safeParse({
    quoteTerms: emptyToNull(formData.get("quoteTerms")),
    depositPercent: depositRaw === null ? null : Number(depositRaw),
    invoiceDueDays: Number(formData.get("invoiceDueDays")),
    warrantyMonths: warrantyRaw === null ? null : Number(warrantyRaw),
    reminderMonths: reminderRaw === null ? null : Number(reminderRaw),
    marketingRemindersEnabled: formData.get("marketingRemindersEnabled") === "on",
  });

  if (!parsed.success) {
    return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };
  }

  const beforeRecord = await getSectorDefault(sector);
  const after = await updateSectorDefaults(sector, parsed.data);

  await writeAudit({
    userId: user.id,
    action: "UPDATE",
    resource: "sectorDefaults",
    resourceId: `${sector}`,
    before: beforeRecord,
    after,
  });

  revalidatePath("/settings/sector-defaults");
  return { ok: true, message: `${sector === "DOMESTIC" ? "Domestic" : "Commercial"} defaults saved` };
}
