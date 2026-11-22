"use server";

import { revalidatePath } from "next/cache";
import * as InvoiceService from "@/services/invoice.service";
import { requirePermission, requireAdmin, ForbiddenError } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import type { RecordActionResult } from "@/components/record-action-button";
import type { Sector } from "@prisma/client";

/**
 * Soft-delete ("void") is Admin-only, enforced here server-side regardless
 * of whether the Delete button was even visible to the caller — the client
 * confirmation dialog is a UX nicety, never the security boundary.
 */
export async function deleteInvoiceAction(id: string): Promise<RecordActionResult> {
  try {
    const actor = await requireAdmin();
    const invoice = await InvoiceService.getInvoice(id);
    if (!invoice) return { ok: false, message: "Invoice not found." };

    await InvoiceService.softDeleteInvoice(id, actor.id);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "DELETE", resource: "invoice", resourceId: id, before: { invoiceNumber: invoice.invoiceNumber }, ip });
    revalidatePath("/invoices");
    revalidatePath("/settings/deleted");
    return { ok: true, message: "Voided" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

export type ChangeInvoiceSectorState = { ok: boolean; message: string } | null;

/** The invoices list row's inline Domestic/Commercial control -- there's no dedicated invoice detail page in this app, so this is the only place it's edited. No cascade: an invoice is a single already-issued record, not a default anything else inherits. */
export async function changeInvoiceSectorAction(id: string, sector: Sector): Promise<ChangeInvoiceSectorState> {
  try {
    await requirePermission("invoices", "update");
    const result = await InvoiceService.changeInvoiceSector(id, sector);
    const { userId, ip } = await actorContext();
    await writeAudit({
      userId, action: "UPDATE", resource: "invoice.sector", resourceId: id,
      before: { sector: result.previousSector }, after: { sector }, ip,
    });
    revalidatePath("/invoices");
    return { ok: true, message: "Saved" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}
