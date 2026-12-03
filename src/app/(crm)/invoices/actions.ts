"use server";

import { revalidatePath } from "next/cache";
import * as InvoiceService from "@/services/invoice.service";
import * as XeroInvoices from "@/services/xero-invoice.service";
import * as XeroSync from "@/services/xero-sync.service";
import { z } from "zod";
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
    // Phase 2B, section 4 -- a Draft in Xero is deleted too; an approved
    // one is left for the owner to void in Xero (the note says so).
    const xeroNote = await XeroInvoices.handleCrmVoidInXero(id);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "DELETE", resource: "invoice", resourceId: id, before: { invoiceNumber: invoice.invoiceNumber }, after: xeroNote ? { xero: xeroNote } : undefined, ip });
    revalidatePath("/invoices");
    revalidatePath("/settings/deleted");
    return { ok: true, message: xeroNote ? `Voided. ${xeroNote}` : "Voided" };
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

    // Phase 2B, section 5 -- Xero-linked invoices take their payments from Xero; never mark them paid by hand.
    const fromXero = await XeroSync.filterXeroPaymentInvoices(parsed.data.invoiceIds);
    const markable = parsed.data.invoiceIds.filter((id) => !fromXero.has(id));
    if (markable.length === 0) return { ok: false, message: "The selected invoices are linked to Xero -- record their payments in Xero, then sync." };
    const result = await InvoiceService.bulkMarkInvoicesPaid(markable, parsed.data.paidOn, parsed.data.method, user.id);
    const { userId, ip } = await actorContext();
    await writeAudit({
      userId, action: "CREATE", resource: "invoice.payment.bulk", resourceId: null,
      after: { count: parsed.data.invoiceIds.length, marked: result.marked, paidOn: parsed.data.paidOn }, ip,
    });

    revalidatePath("/invoices");
    revalidatePath("/dashboard");

    const skippedNote = result.skipped.length > 0 ? ` (${result.skipped.length} already paid, skipped)` : "";
    const xeroNote = fromXero.size > 0 ? ` (${fromXero.size} linked to Xero, skipped -- their payments come from Xero)` : "";
    return { ok: true, message: `Marked ${result.marked} invoice${result.marked === 1 ? "" : "s"} as paid${skippedNote}${xeroNote}` };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

const bulkSendSchema = z.array(z.string().min(1).max(100)).min(1, "Select at least one invoice.").max(100);

export type BulkSendToXeroResult = { ok: boolean; message: string };

/** Phase 2B, section 4 -- the invoices list's "Send selected to Xero". */
export async function bulkSendToXeroAction(invoiceIds: string[]): Promise<BulkSendToXeroResult> {
  try {
    await requirePermission("invoices", "update");
    const parsed = bulkSendSchema.safeParse(invoiceIds);
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Select at least one invoice." };
    const result = await XeroInvoices.pushInvoicesToXero(parsed.data);
    const { userId, ip } = await actorContext();
    await writeAudit({
      userId, ip, action: "SEND", resource: "invoice.xero.bulk",
      after: result.outcomes.map((o) => (o.ok ? { invoice: o.invoiceNumber, result: o.action, contact: o.contactEvent } : { invoice: o.invoiceNumber, result: o.reason, message: o.message })),
    });
    revalidatePath("/invoices");
    const problems = result.outcomes.filter((o) => !o.ok);
    const detail = problems.slice(0, 3).map((o) => `${o.invoiceNumber}: ${o.ok ? "" : o.message}`).join(" ");
    return {
      ok: problems.length === 0,
      message: `${result.sent} sent or updated in Xero${problems.length ? `, ${problems.length} need attention. ${detail}${problems.length > 3 ? " ..." : ""}` : "."}`,
    };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}
