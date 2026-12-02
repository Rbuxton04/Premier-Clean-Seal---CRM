"use server";

import { revalidatePath } from "next/cache";
import * as InvoiceService from "@/services/invoice.service";
import { recordPaymentSchema, markPaidSchema } from "@/validators/invoice-payment";
import { requirePermission, ForbiddenError } from "@/lib/permissions";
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
