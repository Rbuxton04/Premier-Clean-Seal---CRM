import { z } from "zod";
import { leadSourceKinds, partnerActivityKinds, partnerStatuses, partnerTrades } from "@/lib/lead-source";

// Phase 4A, sections 2-3 -- referral partners and Settings -> Lead sources.

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);

export const partnerSchema = z.object({
  name: z.string().trim().min(1, "Enter the partner's name.").max(120),
  company: optionalText(120),
  trade: z.enum(partnerTrades),
  phone: optionalText(40),
  email: z
    .string()
    .trim()
    .max(200)
    .optional()
    .nullable()
    .transform((v) => v || null)
    .refine((v) => v == null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email or leave it blank."),
  area: optionalText(80),
  notes: optionalText(4000),
  status: z.enum(partnerStatuses),
  customerId: optionalText(60),
});
export type PartnerFormInput = z.infer<typeof partnerSchema>;

/** "Add new partner" inline on the enquiry page -- just enough to save one. */
export const quickPartnerSchema = partnerSchema.pick({ name: true, company: true, trade: true, phone: true });

export const partnerActivitySchema = z.object({
  kind: z.enum(partnerActivityKinds),
  note: optionalText(2000),
});

export const leadSourceSchema = z.object({
  name: z.string().trim().min(1, "Give the source a name.").max(80),
  kind: z.enum(leadSourceKinds),
  active: z.boolean().default(true),
});

export const partnerQuietDaysSchema = z.coerce.number().int().min(14, "At least 14 days.").max(730, "At most 730 days.");
