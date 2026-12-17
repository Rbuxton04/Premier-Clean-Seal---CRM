import { z } from "zod";

// Phase 4A, section 1 -- follow-up inputs (the /follow-ups page and the
// "Add follow-up" form on customer, enquiry, quote, job and partner pages).

export const followUpKinds = ["CALL", "EMAIL", "VISIT", "OTHER"] as const;
export const followUpSources = ["MANUAL", "QUOTE_CHASE", "PARTNER", "OUTREACH", "TENDER"] as const;

export const followUpKindLabels: Record<(typeof followUpKinds)[number], string> = {
  CALL: "Call",
  EMAIL: "Email",
  VISIT: "Visit",
  OTHER: "Other",
};

export const followUpSourceLabels: Record<(typeof followUpSources)[number], string> = {
  MANUAL: "Added by hand",
  QUOTE_CHASE: "Quote follow-up",
  PARTNER: "Referral partner",
  OUTREACH: "Outreach",
  TENDER: "Tender",
};

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.");
const optionalId = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

export const followUpSchema = z.object({
  dueDate: isoDate,
  kind: z.enum(followUpKinds),
  title: z.string().trim().min(1, "Say what needs doing.").max(200, "Keep the title under 200 characters."),
  note: z.string().trim().max(2000).optional().nullable().transform((v) => v || null),
  assignedToId: optionalId,
  customerId: optionalId,
  enquiryId: optionalId,
  quoteId: optionalId,
  jobId: optionalId,
  referralPartnerId: optionalId,
  prospectId: optionalId,
});
export type FollowUpFormInput = z.infer<typeof followUpSchema>;

export const editFollowUpSchema = followUpSchema.pick({ dueDate: true, kind: true, title: true, note: true, assignedToId: true });

export const completeFollowUpSchema = z.object({
  id: z.string().min(1),
  outcome: z.string().trim().max(2000).optional().nullable().transform((v) => v || null),
});

export const snoozeFollowUpSchema = z.object({ id: z.string().min(1), to: isoDate });
