"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { approveQuoteSchema, rejectQuoteSchema } from "@/validators/quote";
import * as QuoteService from "@/services/quote.service";
import { checkRateLimit } from "@/lib/rate-limit";

export type ApprovalFormState = { ok: boolean; message: string } | null;

export async function approveQuoteAction(token: string, _prev: ApprovalFormState, formData: FormData): Promise<ApprovalFormState> {
  const { allowed } = checkRateLimit(`quote-approve:${token}`);
  if (!allowed) return { ok: false, message: "Too many attempts — please try again shortly." };

  const parsed = approveQuoteSchema.safeParse({ name: formData.get("name"), customerReference: formData.get("customerReference") || undefined });
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please type your name." };

  const ip = headers().get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const quote = await QuoteService.getQuoteByToken(token);
  const result = await QuoteService.approveQuote(token, parsed.data.name, ip, parsed.data.customerReference);
  revalidatePath(`/quote/${token}`);
  // Also revalidate the staff-facing CRM views so "Convert to job" becomes
  // available there as soon as staff next look, not just on this page.
  if (quote) {
    revalidatePath(`/quotes/${quote.id}`);
    revalidatePath("/quotes");
  }
  return result.ok ? { ok: true, message: "Quote approved — thank you!" } : { ok: false, message: result.message };
}

export async function rejectQuoteAction(token: string, _prev: ApprovalFormState, formData: FormData): Promise<ApprovalFormState> {
  const { allowed } = checkRateLimit(`quote-reject:${token}`);
  if (!allowed) return { ok: false, message: "Too many attempts — please try again shortly." };

  const parsed = rejectQuoteSchema.safeParse({ reason: formData.get("reason") || undefined });
  if (!parsed.success) return { ok: false, message: "Something went wrong." };

  const quote = await QuoteService.getQuoteByToken(token);
  const result = await QuoteService.rejectQuote(token, parsed.data.reason);
  revalidatePath(`/quote/${token}`);
  if (quote) {
    revalidatePath(`/quotes/${quote.id}`);
    revalidatePath("/quotes");
  }
  return result.ok ? { ok: true, message: "Quote declined." } : { ok: false, message: result.message };
}
