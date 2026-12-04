"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { quoteFormSchema } from "@/validators/quote";
import * as QuoteService from "@/services/quote.service";
import * as JobService from "@/services/job.service";
import { linkTakeoffToQuote } from "@/services/takeoff.service";
import type { SendQuoteResult } from "@/services/quote.service";
import type { ConvertToJobResult } from "@/services/job.service";
import { writeAudit, actorContext } from "@/lib/audit";
import { requireAdmin, ForbiddenError, can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { markQuoteLostSchema, snoozeQuoteFollowUpsSchema } from "@/validators/quote";
import { sendQuoteFollowUpNow, snoozeQuoteFollowUps } from "@/services/quote-follow-up.service";
import type { RecordActionResult } from "@/components/record-action-button";

export type QuoteFormState = { ok: boolean; message: string; errors?: Record<string, string> } | null;

function fieldErrors(e: import("zod").ZodError) {
  const errors: Record<string, string> = {};
  for (const issue of e.errors) errors[String(issue.path[0])] = issue.message;
  return errors;
}

function parseQuoteForm(formData: FormData) {
  let lineItems: unknown[] = [];
  try {
    lineItems = JSON.parse(String(formData.get("lineItemsJson") || "[]"));
  } catch {
    lineItems = [];
  }
  return quoteFormSchema.safeParse({
    customerId: formData.get("customerId"),
    enquiryId: formData.get("enquiryId") || undefined,
    sector: formData.get("sector") || undefined,
    scopeOfWorks: formData.get("scopeOfWorks"),
    depositAmount: formData.get("depositAmount") || undefined,
    terms: formData.get("terms") || undefined,
    warrantyMonths: formData.get("warrantyMonths") || undefined,
    customerReference: formData.get("customerReference") || undefined,
    lineItems,
  });
}

export async function createQuoteAction(_prev: QuoteFormState, formData: FormData): Promise<QuoteFormState> {
  const parsed = parseQuoteForm(formData);
  if (!parsed.success) return { ok: false, message: "Please fix the errors below.", errors: fieldErrors(parsed.error) };

  const quote = await QuoteService.createQuote(parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "CREATE", resource: "quote", resourceId: quote.id, after: { customerId: parsed.data.customerId }, ip });

  // Set only when this quote was created from the measuring tool's "Create
  // quote from takeoff" action (see QuoteBuilder's takeoffId prop) -- links
  // the two records both ways and backfills the takeoff's customer if it
  // didn't have one yet.
  const takeoffId = formData.get("takeoffId");
  if (takeoffId) {
    await linkTakeoffToQuote(String(takeoffId), quote.id, parsed.data.customerId);
    revalidatePath(`/drawings/${takeoffId}`);
  }

  revalidatePath("/quotes");
  redirect(`/quotes/${quote.id}`);
}

export async function updateQuoteAction(id: string, _prev: QuoteFormState, formData: FormData): Promise<QuoteFormState> {
  const existing = await QuoteService.getQuote(id);
  if (!existing) return { ok: false, message: "Quote not found." };
  if (existing.status !== "DRAFT") return { ok: false, message: "Only draft quotes can be edited." };

  const parsed = parseQuoteForm(formData);
  if (!parsed.success) return { ok: false, message: "Please fix the errors below.", errors: fieldErrors(parsed.error) };

  await QuoteService.updateQuote(id, parsed.data);
  const { userId, ip } = await actorContext();
  await writeAudit({
    userId, action: "UPDATE", resource: "quote", resourceId: id,
    before: { total: existing.total, status: existing.status, sector: existing.sector },
    after: parsed.data.sector ? { sector: parsed.data.sector } : undefined,
    ip,
  });
  revalidatePath(`/quotes/${id}`);
  return { ok: true, message: "Saved" };
}

export async function sendQuoteAction(id: string): Promise<SendQuoteResult> {
  const actor = await getCurrentUser();
  const result = await QuoteService.sendQuote(id, actor?.id ?? null);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "SEND", resource: "quote", resourceId: id, after: { emailed: result.emailed }, ip });
  revalidatePath(`/quotes/${id}`);
  revalidatePath("/quotes");
  return result;
}

export async function convertToJobAction(quoteId: string): Promise<ConvertToJobResult> {
  const result = await JobService.convertQuoteToJob(quoteId);
  revalidatePath(`/quotes/${quoteId}`);
  revalidatePath("/jobs");
  return result;
}

/**
 * Soft-delete is Admin-only, enforced here server-side regardless of
 * whether the Delete button was even visible to the caller — the client
 * confirmation dialog is a UX nicety, never the security boundary.
 */
export async function deleteQuoteAction(id: string): Promise<RecordActionResult> {
  try {
    const actor = await requireAdmin();
    const quote = await QuoteService.getQuote(id);
    if (!quote) return { ok: false, message: "Quote not found." };

    await QuoteService.softDeleteQuote(id, actor.id);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "DELETE", resource: "quote", resourceId: id, before: { quoteNumber: quote.quoteNumber }, ip });
    revalidatePath("/quotes");
    revalidatePath("/settings/deleted");
    return { ok: true, message: "Deleted" };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Phase 4A, section 4 -- lost reasons and quote follow-ups.
// ---------------------------------------------------------------------------

async function quoteEditor() {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "quotes", "update"))) return null;
  return user;
}

function revalidateQuote(id: string): void {
  revalidatePath(`/quotes/${id}`);
  revalidatePath("/quotes");
  revalidatePath("/follow-ups");
}

/** Staff mark a quote as lost -- a reason is required. Also used to correct the reason on a quote that's already lost. */
export async function markQuoteLostAction(id: string, input: unknown): Promise<RecordActionResult> {
  const user = await quoteEditor();
  if (!user) return { ok: false, message: "You don't have permission to change quotes." };
  const parsed = markQuoteLostSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Choose why the quote was lost." };
  const before = await QuoteService.getQuote(id);
  if (!before) return { ok: false, message: "Quote not found." };
  const r = before.status === "REJECTED"
    ? await QuoteService.updateLostReason(id, parsed.data.reason, parsed.data.note)
    : await QuoteService.markQuoteLost(id, parsed.data.reason, parsed.data.note);
  if (!r.ok) return { ok: false, message: r.message };
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "quote.lost", resourceId: id, before: { status: before.status, lostReason: before.lostReason, lostNote: before.lostNote }, after: parsed.data, ip });
  revalidateQuote(id);
  return { ok: true, message: before.status === "REJECTED" ? "Reason updated" : "Marked as lost" };
}

export async function snoozeQuoteFollowUpsAction(id: string, input: unknown): Promise<RecordActionResult> {
  const user = await quoteEditor();
  if (!user) return { ok: false, message: "You don't have permission to change quotes." };
  const parsed = snoozeQuoteFollowUpsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Pick a date." };
  const before = await QuoteService.getQuote(id);
  if (!before) return { ok: false, message: "Quote not found." };
  await snoozeQuoteFollowUps(id, parsed.data.until);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "quote.followUpSnooze", resourceId: id, before: { followUpSnoozedUntil: before.followUpSnoozedUntil }, after: { followUpSnoozedUntil: parsed.data.until }, ip });
  revalidateQuote(id);
  return { ok: true, message: parsed.data.until ? `Follow-ups snoozed until ${new Date(`${parsed.data.until}T12:00:00Z`).toLocaleDateString("en-GB")}` : "Snooze cleared" };
}

export async function sendQuoteFollowUpNowAction(id: string, step: number): Promise<RecordActionResult> {
  const user = await quoteEditor();
  if (!user) return { ok: false, message: "You don't have permission to change quotes." };
  const r = await sendQuoteFollowUpNow(id, user.id, step);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "SEND", resource: "quote.followUp", resourceId: id, after: { step, ok: r.ok, message: r.message }, ip });
  revalidateQuote(id);
  return r;
}
