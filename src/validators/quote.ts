import { z } from "zod";
import { quoteLostReasons } from "@/lib/quote-follow-up-math";
import { sectors } from "@/lib/sector";

export const quoteStatuses = ["DRAFT", "SENT", "VIEWED", "APPROVED", "REJECTED", "EXPIRED"] as const;

export const quoteStatusLabels: Record<(typeof quoteStatuses)[number], string> = {
  DRAFT: "Draft",
  SENT: "Sent",
  VIEWED: "Viewed",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
};

export const quoteStatusBadgeVariant: Record<(typeof quoteStatuses)[number], "default" | "secondary" | "outline" | "success" | "warning"> = {
  DRAFT: "outline",
  SENT: "secondary",
  VIEWED: "secondary",
  APPROVED: "success",
  REJECTED: "warning",
  EXPIRED: "warning",
};

// Phase 2A, section 2 -- additive, defaults STANDARD/LABOUR. Only commercial
// quotes show controls for these in the builder, but every line carries
// them so they already exist by the time CIS (section 4) needs cisCategory.
export const lineItemKinds = ["STANDARD", "DAY_RATE", "DEPOSIT_DEDUCTION"] as const;
export const cisCategories = ["LABOUR", "MATERIALS"] as const;

export const lineItemSchema = z.object({
  description: z.string().min(1, "Description is required"),
  quantity: z.coerce.number().positive("Quantity must be greater than 0"),
  unit: z.string().min(1, "Unit is required"),
  unitPrice: z.coerce.number().nonnegative("Unit price can't be negative"),
  kind: z.enum(lineItemKinds).default("STANDARD"),
  cisCategory: z.enum(cisCategories).default("LABOUR"),
});
export type LineItemInput = z.infer<typeof lineItemSchema>;

export const quoteFormSchema = z.object({
  customerId: z.string().min(1, "Select a customer"),
  enquiryId: z.string().optional(),
  // Optional: the builder always submits one, but createQuote falls back
  // to computing it (enquiry's sector, else the customer's) when it's
  // missing -- see the comment there.
  sector: z.enum(sectors).optional(),
  scopeOfWorks: z.string().min(1, "Scope of works is required"),
  depositAmount: z.coerce.number().nonnegative().optional(),
  terms: z.string().optional(),
  warrantyMonths: z.coerce.number().int().nonnegative().optional(),
  // Phase 2A, section 3.
  customerReference: z.string().max(100).optional(),
  lineItems: z.array(lineItemSchema).min(1, "Add at least one line item"),
});
export type QuoteFormInput = z.infer<typeof quoteFormSchema>;

export const approveQuoteSchema = z.object({
  name: z.string().min(1, "Please type your name to approve this quote"),
  // Phase 2A, section 3 -- required only when the quote's customer has
  // poRequired set; enforced in the approve action, not here, since that
  // depends on data this schema alone doesn't have.
  customerReference: z.string().max(100).optional(),
});

export const rejectQuoteSchema = z.object({
  reason: z.string().optional(),
});

export const quoteUnits = ["metres", "hours", "each", "tubes", "day"] as const;

// Phase 4A, section 4 -- staff marking a quote as lost must give a reason.
export const markQuoteLostSchema = z.object({
  reason: z.enum(quoteLostReasons, { errorMap: () => ({ message: "Choose why the quote was lost." }) }),
  note: z.string().trim().max(2000).optional().nullable().transform((v) => v || null),
});

export const snoozeQuoteFollowUpsSchema = z.object({
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.").nullable(),
});

const quoteFollowUpStepSchema = z.object({
  step: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  kind: z.enum(["CALL", "EMAIL"]),
  enabled: z.boolean(),
  offsetDays: z.coerce.number().int().min(1, "Offsets start at 1 working day.").max(60, "At most 60 working days."),
  subject: z.string().max(200),
  body: z.string().max(4000),
});
export const quoteFollowUpStepsSchema = z
  .array(quoteFollowUpStepSchema)
  .length(3)
  .superRefine((steps, ctx) => {
    const sorted = [...steps].sort((a, b) => a.step - b.step);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].offsetDays <= sorted[i - 1].offsetDays) ctx.addIssue({ code: "custom", message: `Step ${sorted[i].step} must come after step ${sorted[i - 1].step}.` });
    }
    for (const s of sorted) {
      if (s.kind === "EMAIL" && s.enabled && (!s.subject.trim() || !s.body.trim())) ctx.addIssue({ code: "custom", message: `Step ${s.step} needs a subject and a message before it can be switched on.` });
    }
  });
