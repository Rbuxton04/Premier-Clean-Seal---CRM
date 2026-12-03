"use server";

import { revalidatePath } from "next/cache";
import * as InvoiceService from "@/services/invoice.service";
import * as ChaserService from "@/services/chaser.service";
import { recordPaymentSchema, markPaidSchema, lineItemSchema, unlockInvoiceSchema } from "@/validators/invoice-payment";
import { requirePermission, requireAdmin, ForbiddenError } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import type { RecordActionResult } from "@/components/record-action-button";

export type RecordPaymentState = { ok: boolean; message: string } | null;

export async function recordPaymentAction(invoiceId: string, _prev: RecordPaymentState, formData: FormData): Promise<RecordPaymentState> {
  try {
    const user = await requirePermission("invoices", "update");
    const parsed = recordPaymentSchema.safeParse({
      amount: formData.get("amount"),
      cisDeducted: formData.get("cisDeducted") || 0,
      paidOn: formData.get("paidOn"),
      method: formData.get("method"),
      reference: formData.get("reference") || undefined,
    });
    if (!parsed.success) {
      return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };
    }

    const { payment, derived } = await InvoiceService.recordPayment(invoiceId, {
      amount: parsed.data.amount,
      cisDeducted: parsed.data.cisDeducted,
      paidOn: parsed.data.paidOn,
      method: parsed.data.method,
      reference: parsed.data.reference,
      createdById: user.id,
    });

    const { userId, ip } = await actorContext();
    await writeAudit({
      userId, action: "CREATE", resource: "invoice.payment", resourceId: payment.id,
      after: { invoiceId, amount: parsed.data.amount, cisDeducted: parsed.data.cisDeducted, method: parsed.data.method }, ip,
    });

    revalidatePath(`/invoices/${invoiceId}`);
    revalidatePath("/invoices");
    revalidatePath("/dashboard");

    return {
      ok: true,
      message: derived.overpaid
        ? `Recorded -- this invoice is now overpaid by ${(-derived.balance).toFixed(2)}`
        : derived.status === "PAID"
          ? "Recorded -- invoice is now paid in full"
          : "Payment recorded",
    };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function undoPaymentAction(invoiceId: string, paymentId: string): Promise<RecordActionResult> {
  try {
    await requirePermission("invoices", "update");
    await InvoiceService.undoPayment(paymentId);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "DELETE", resource: "invoice.payment", resourceId: paymentId, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    revalidatePath("/invoices");
    revalidatePath("/dashboard");
    return { ok: true, message: "Undone" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

export type MarkPaidState = { ok: boolean; message: string } | null;

export async function markInvoicePaidAction(invoiceId: string, _prev: MarkPaidState, formData: FormData): Promise<MarkPaidState> {
  try {
    const user = await requirePermission("invoices", "update");
    const parsed = markPaidSchema.safeParse({ paidOn: formData.get("paidOn"), method: formData.get("method") });
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };

    const result = await InvoiceService.markInvoicePaidForBalance(invoiceId, parsed.data.paidOn, parsed.data.method, user.id);
    if (!result.ok) return { ok: false, message: result.message };

    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "CREATE", resource: "invoice.payment", resourceId: invoiceId, after: { markPaid: true, paidOn: parsed.data.paidOn }, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    revalidatePath("/invoices");
    revalidatePath("/dashboard");
    return { ok: true, message: `Invoice ${result.invoiceNumber} marked paid` };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

export type SendInvoiceState =
  | { ok: true; emailed: boolean; to: string | null; viewUrl: string; pdfHref: string }
  | { ok: false; message: string }
  | null;

export async function sendInvoiceAction(invoiceId: string): Promise<SendInvoiceState> {
  try {
    await requirePermission("invoices", "update");
    const result = await InvoiceService.sendInvoice(invoiceId);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "SEND", resource: "invoice", resourceId: invoiceId, after: { emailed: result.emailed, to: result.to }, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Phase 2A, section 2 -- line items.
// ---------------------------------------------------------------------------

export type LineItemState = { ok: boolean; message: string } | null;

function parseLineItemForm(formData: FormData) {
  return lineItemSchema.safeParse({
    description: formData.get("description"),
    quantity: formData.get("quantity"),
    unit: formData.get("unit"),
    unitPrice: formData.get("unitPrice"),
    cisCategory: formData.get("cisCategory") || "LABOUR",
  });
}

export async function addLineItemAction(invoiceId: string, _prev: LineItemState, formData: FormData): Promise<LineItemState> {
  try {
    await requirePermission("invoices", "update");
    const parsed = parseLineItemForm(formData);
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };

    await InvoiceService.addLineItem(invoiceId, parsed.data);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "CREATE", resource: "invoice.lineItem", resourceId: invoiceId, after: parsed.data, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, message: "Line added" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    if (err instanceof Error) return { ok: false, message: err.message };
    throw err;
  }
}

export async function updateLineItemAction(invoiceId: string, lineId: string, _prev: LineItemState, formData: FormData): Promise<LineItemState> {
  try {
    await requirePermission("invoices", "update");
    const parsed = parseLineItemForm(formData);
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Check the form and try again." };

    await InvoiceService.updateLineItem(invoiceId, lineId, parsed.data);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "UPDATE", resource: "invoice.lineItem", resourceId: lineId, after: parsed.data, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, message: "Line updated" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    if (err instanceof Error) return { ok: false, message: err.message };
    throw err;
  }
}

export async function removeLineItemAction(invoiceId: string, lineId: string): Promise<RecordActionResult> {
  try {
    await requirePermission("invoices", "update");
    await InvoiceService.removeLineItem(invoiceId, lineId);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "DELETE", resource: "invoice.lineItem", resourceId: lineId, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, message: "Removed" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    if (err instanceof Error) return { ok: false, message: err.message };
    throw err;
  }
}

export async function reorderLineItemsAction(invoiceId: string, orderedLineIds: string[]): Promise<RecordActionResult> {
  try {
    await requirePermission("invoices", "update");
    await InvoiceService.reorderLineItems(invoiceId, orderedLineIds);
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, message: "Reordered" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    if (err instanceof Error) return { ok: false, message: err.message };
    throw err;
  }
}

export type UpdatePoState = { ok: boolean; message: string } | null;

/** Phase 2A, section 3. */
export async function updateInvoicePoNumberAction(invoiceId: string, _prev: UpdatePoState, formData: FormData): Promise<UpdatePoState> {
  try {
    await requirePermission("invoices", "update");
    const poNumber = String(formData.get("poNumber") ?? "").trim() || null;
    const result = await InvoiceService.updateInvoicePoNumber(invoiceId, poNumber);
    const { userId, ip } = await actorContext();
    await writeAudit({
      userId, action: "UPDATE", resource: "invoice.poNumber", resourceId: invoiceId,
      before: { poNumber: result.previousPoNumber }, after: { poNumber }, ip,
    });
    revalidatePath(`/invoices/${invoiceId}`);
    revalidatePath("/invoices");
    return { ok: true, message: "Saved" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

/** Phase 2A, section 4.8 -- a plain toggle; the owner/accountant decides when it applies. */
export async function toggleReverseChargeAction(invoiceId: string, reverseCharge: boolean): Promise<RecordActionResult> {
  try {
    await requirePermission("invoices", "update");
    await InvoiceService.updateInvoiceReverseCharge(invoiceId, reverseCharge);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "UPDATE", resource: "invoice.reverseCharge", resourceId: invoiceId, after: { reverseCharge }, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, message: reverseCharge ? "Reverse charge on" : "Reverse charge off" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

/** Phase 2A, section 4. */
export async function suggestMaterialsLineAction(invoiceId: string): Promise<RecordActionResult> {
  try {
    await requirePermission("invoices", "update");
    const result = await InvoiceService.suggestMaterialsLineFromJob(invoiceId);
    if (!result.added) return { ok: false, message: "No recorded material cost on this job to suggest." };
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "CREATE", resource: "invoice.lineItem", resourceId: invoiceId, after: { suggestedMaterials: result.amount }, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, message: `Added a materials line for ${result.amount.toFixed(2)}` };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    if (err instanceof Error) return { ok: false, message: err.message };
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Phase 2A, section 5 -- Chase now (preview first) and Pause chasing.
// ---------------------------------------------------------------------------

export type ChaserPreview = { step: { offsetDays: number; subject: string; body: string }; rendered: { subject: string; body: string } } | null;

export async function previewChaseAction(invoiceId: string): Promise<ChaserPreview> {
  await requirePermission("invoices", "update");
  return ChaserService.previewNextChaserStep(invoiceId);
}

export async function chaseNowAction(invoiceId: string): Promise<RecordActionResult> {
  try {
    await requirePermission("invoices", "update");
    const result = await ChaserService.chaseNow(invoiceId);
    if (result.ok) {
      const { userId, ip } = await actorContext();
      await writeAudit({ userId, action: "SEND", resource: "invoice.chaser", resourceId: invoiceId, after: { manual: true }, ip });
      revalidatePath(`/invoices/${invoiceId}`);
    }
    return result;
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function togglePauseChasingAction(invoiceId: string, paused: boolean): Promise<RecordActionResult> {
  try {
    await requirePermission("invoices", "update");
    await ChaserService.pauseChasing(invoiceId, paused);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "UPDATE", resource: "invoice.chasersPaused", resourceId: invoiceId, after: { paused }, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, message: paused ? "Chasing paused" : "Chasing resumed" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

export type UnlockState = { ok: boolean; message: string } | null;

/** Admin-only -- the reason goes in the audit log, not stored on the invoice itself. */
export async function unlockInvoiceAction(invoiceId: string, _prev: UnlockState, formData: FormData): Promise<UnlockState> {
  try {
    const actor = await requireAdmin();
    const parsed = unlockInvoiceSchema.safeParse({ reason: formData.get("reason") });
    if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Enter a reason." };

    const result = await InvoiceService.unlockInvoiceForEditing(invoiceId);
    const { ip } = await actorContext();
    await writeAudit({ userId: actor.id, action: "UPDATE", resource: "invoice.unlock", resourceId: invoiceId, after: { reason: parsed.data.reason }, ip });
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: true, message: `${result.invoiceNumber} unlocked for editing` };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}
