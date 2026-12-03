"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, ForbiddenError } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import * as XeroConnection from "@/services/xero-connection.service";
import * as XeroSettings from "@/services/xero-settings.service";
import { xeroSettingsSchema } from "@/validators/xero";
import * as XeroInvoices from "@/services/xero-invoice.service";
import { describeXeroError } from "@/services/xero-api.service";
import * as XeroSync from "@/services/xero-sync.service";
import type { RecordActionResult } from "@/components/record-action-button";

// Phase 2B, section 1 -- Settings -> Integrations -> Xero. Admin only,
// checked here server-side on every action (the page hiding the buttons is
// only a UX nicety).

export async function disconnectXeroAction(): Promise<RecordActionResult> {
  try {
    const actor = await requireAdmin();
    const result = await XeroConnection.disconnectXero(actor.id);
    const { ip } = await actorContext();
    await writeAudit({ userId: actor.id, action: "DISCONNECT", resource: "xero.connection", after: { revokedAtXero: result.revokedAtXero }, ip });
    revalidatePath("/settings/integrations");
    return {
      ok: true,
      message: result.revokedAtXero ? "Disconnected from Xero" : "Disconnected here -- Xero didn't confirm, so also remove the app in Xero's own settings (Connected apps)",
    };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

const chooseTenantSchema = z.object({ tenantId: z.string().min(1, "Pick an organisation.") });

export type ChooseTenantState = { ok: boolean; message: string } | null;

export async function chooseXeroTenantAction(_prev: ChooseTenantState, formData: FormData): Promise<ChooseTenantState> {
  try {
    const actor = await requireAdmin();
    const parsed = chooseTenantSchema.safeParse({ tenantId: formData.get("tenantId") });
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Pick an organisation." };
    const result = await XeroConnection.chooseXeroTenant(parsed.data.tenantId);
    const { ip } = await actorContext();
    await writeAudit({ userId: actor.id, action: "UPDATE", resource: "xero.connection", after: { chosenOrganisation: result.tenantName }, ip });
    revalidatePath("/settings/integrations");
    return { ok: true, message: `Connected to ${result.tenantName ?? "Xero"}` };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    if (err instanceof Error) return { ok: false, message: err.message };
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Phase 2B, section 2 -- mapping settings.
// ---------------------------------------------------------------------------

export type SaveXeroSettingsState = { ok: boolean; message: string } | null;

export async function saveXeroSettingsAction(_prev: SaveXeroSettingsState, formData: FormData): Promise<SaveXeroSettingsState> {
  try {
    const actor = await requireAdmin();
    const textOrNull = (key: string): string | null => {
      const v = String(formData.get(key) ?? "").trim();
      return v === "" ? null : v;
    };
    const parsed = xeroSettingsSchema.safeParse({
      labourAccountCode: textOrNull("labourAccountCode"),
      materialsAccountCode: textOrNull("materialsAccountCode"),
      noVatTaxType: textOrNull("noVatTaxType"),
      vatTaxType: textOrNull("vatTaxType"),
      reverseChargeTaxType: textOrNull("reverseChargeTaxType"),
      sendStatus: formData.get("sendStatus"),
      sendMode: formData.get("sendMode"),
      brandingThemeId: textOrNull("brandingThemeId"),
    });
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };

    const { before } = await XeroSettings.saveXeroSettings(parsed.data, actor.id);
    const { ip } = await actorContext();
    await writeAudit({ userId: actor.id, action: "UPDATE", resource: "xero.settings", before, after: parsed.data, ip });
    revalidatePath("/settings/integrations");
    return { ok: true, message: "Xero mapping saved" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Phase 2B, section 4.6 -- one-off "Link existing Xero invoices".
// ---------------------------------------------------------------------------

const linkPairsSchema = z
  .array(z.object({ invoiceId: z.string().min(1).max(100), xeroInvoiceId: z.string().min(1).max(100) }))
  .min(1, "Tick at least one match.")
  .max(500);

export async function confirmInvoiceLinksAction(pairs: Array<{ invoiceId: string; xeroInvoiceId: string }>): Promise<{ ok: boolean; message: string }> {
  try {
    const actor = await requireAdmin();
    const parsed = linkPairsSchema.safeParse(pairs);
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Tick at least one match." };
    const result = await XeroInvoices.confirmInvoiceLinks(parsed.data);
    const { ip } = await actorContext();
    await writeAudit({ userId: actor.id, action: "UPDATE", resource: "invoice.xero.linkExisting", after: { requested: parsed.data.length, ...result }, ip });
    revalidatePath("/settings/integrations/link-invoices");
    revalidatePath("/invoices");
    const skipped = result.skipped.length ? ` ${result.skipped.length} skipped: ${result.skipped.slice(0, 3).map((s) => `${s.invoiceNumber} (${s.message})`).join(", ")}.` : "";
    return { ok: result.skipped.length === 0, message: `Linked ${result.linked} invoice${result.linked === 1 ? "" : "s"}${result.contactsLinked ? ` and ${result.contactsLinked} customer contact${result.contactsLinked === 1 ? "" : "s"}` : ""}.${skipped}` };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    return { ok: false, message: describeXeroError(err) };
  }
}

/** Phase 2B, section 5 -- the settings card's "Sync now": a full payment sync of every linked invoice. */
export async function syncXeroNowAction(): Promise<RecordActionResult> {
  try {
    const actor = await requireAdmin();
    const r = await XeroSync.runXeroSync("MANUAL");
    const { ip } = await actorContext();
    await writeAudit({
      userId: actor.id, action: "RUN", resource: "xero.sync",
      after: { ok: r.ok, skipped: r.skipped, invoicesChecked: r.invoicesChecked, paymentsAdded: r.paymentsAdded, paymentsRemoved: r.paymentsRemoved, invoicesFlagged: r.invoicesFlagged }, ip,
    });
    revalidatePath("/settings/integrations");
    revalidatePath("/invoices");
    revalidatePath("/dashboard");
    if (r.skipped) return { ok: false, message: "Xero isn't connected." };
    if (!r.ok) return { ok: false, message: `Sync failed: ${r.error ?? "unknown error"}` };
    return {
      ok: true,
      message: `Synced: ${r.invoicesChecked} changed invoice${r.invoicesChecked === 1 ? "" : "s"} checked, ${r.paymentsAdded} payment${r.paymentsAdded === 1 ? "" : "s"} added, ${r.paymentsRemoved} removed${r.invoicesFlagged ? `, ${r.invoicesFlagged} to check` : ""}`,
    };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}
