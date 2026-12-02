"use server";

import { revalidatePath } from "next/cache";
import * as InvoiceService from "@/services/invoice.service";
import { requirePermission, requireAdmin, ForbiddenError } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { bulkMarkPaidSchema } from "@/validators/invoice-payment";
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

export type BulkMarkPaidState = { ok: boolean; message: string } | null;

/** The invoices list's "Mark selected as paid" bar (Phase 2A, section 1.5) -- records one payment per selected invoice for its own current balance. */
export async function bulkMarkInvoicesPaidAction(_prev: BulkMarkPaidState, formData: FormData): Promise<BulkMarkPaidState> {
  try {
    const user = await requirePermission("invoices", "update");
    const parsed = bulkMarkPaidSchema.safeParse({
      invoiceIds: formData.getAll("invoiceIds"),
      paidOn: formData.get("paidOn"),
      method: formData.get("method"),
    });
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };

    const result = await InvoiceService.bulkMarkInvoicesPaid(parsed.data.invoiceIds, parsed.data.paidOn, parsed.data.method, user.id);
    const { userId, ip } = await actorContext();
    await writeAudit({
      userId, action: "CREATE", resource: "invoice.payment.bulk", resourceId: null,
      after: { count: parsed.data.invoiceIds.length, marked: result.marked, paidOn: parsed.data.paidOn }, ip,
    });

    revalidatePath("/invoices");
    revalidatePath("/dashboard");

    const skippedNote = result.skipped.length > 0 ? ` (${result.skipped.length} already paid, skipped)` : "";
    return { ok: true, message: `Marked ${result.marked} invoice${result.marked === 1 ? "" : "s"} as paid${skippedNote}` };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}
