import { z } from "zod";
import { activityKinds, outcomes, prospectStages, prospectTypes } from "@/lib/outreach-rules";

// Phase 4B -- commercial outreach (prospects, business contacts, activities).

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);

const optionalEmail = z
  .string()
  .trim()
  .max(200)
  .optional()
  .nullable()
  .transform((v) => v || null)
  .refine((v) => v == null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid work email or leave it blank.");

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const optionalYmd = z
  .string()
  .optional()
  .nullable()
  .transform((v) => v || null)
  .refine((v) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Pick a valid date.");

const optionalWebsite = optionalText(300).transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v));

const optionalMoney = z
  .union([z.string(), z.number()])
  .optional()
  .nullable()
  .transform((v) => (v === "" || v == null ? null : Number(v)))
  .refine((v) => v == null || (Number.isFinite(v) && v >= 0 && v < 1e10), "Enter a value in pounds, or leave it blank.");

const optionalInt = z
  .union([z.string(), z.number()])
  .optional()
  .nullable()
  .transform((v) => (v === "" || v == null ? null : Number(v)))
  .refine((v) => v == null || (Number.isInteger(v) && v >= 0 && v < 100000), "Enter a whole number, or leave it blank.");

export const prospectSchema = z.object({
  name: z.string().trim().min(1, "Enter the organisation's name.").max(160),
  type: z.enum(prospectTypes),
  town: optionalText(80),
  region: optionalText(80),
  postcode: optionalText(12).transform((v) => (v ? v.toUpperCase() : v)),
  website: optionalWebsite,
  estimatedAnnualValue: optionalMoney,
  rooms: optionalInt,
  source: optionalText(80),
  notes: optionalText(4000),
  ownerId: optionalText(60),
  hotelPropertyId: optionalText(60),
  hotelGroupId: optionalText(60),
  referralPartnerId: optionalText(60),
});
export type ProspectFormInput = z.infer<typeof prospectSchema>;

/** Business contact details only: name, role, work email, work phone. */
export const prospectContactSchema = z.object({
  name: z.string().trim().min(1, "Enter the contact's name.").max(120),
  role: optionalText(80),
  email: optionalEmail,
  phone: optionalText(40),
  isPrimary: z.boolean().default(false),
  notes: optionalText(1000),
});
export type ProspectContactInput = z.infer<typeof prospectContactSchema>;

/** A new prospect with (optionally) its first contact -- the "New prospect" form and "Create prospect" from a hotel. */
export const newProspectSchema = prospectSchema.extend({
  contact: prospectContactSchema.optional().nullable(),
});
export type NewProspectInput = z.infer<typeof newProspectSchema>;

export const logActivitySchema = z
  .object({
    kind: z.enum(activityKinds),
    outcome: z.enum(outcomes).optional().nullable().transform((v) => v ?? null),
    summary: optionalText(2000),
    contactId: optionalText(60),
    /** UK date it happened; blank = now. */
    occurredOn: optionalYmd,
  })
  .refine((v) => v.outcome == null || v.kind === "CALL" || v.kind === "VOICEMAIL", { message: "Only a call has an outcome.", path: ["outcome"] });
export type LogActivityInput = z.infer<typeof logActivitySchema>;

/** Moving a prospect to a stage (drag on the board, or the buttons on its page). */
export const stageChangeSchema = z
  .object({
    stage: z.enum(prospectStages),
    notNowUntil: optionalYmd,
    lostReason: optionalText(500),
    customerId: optionalText(60),
  })
  .refine((v) => v.stage !== "NOT_NOW" || v.notNowUntil != null, { message: "Pick a recontact date.", path: ["notNowUntil"] })
  .refine((v) => v.stage !== "LOST" || v.lostReason != null, { message: "Say why it was lost.", path: ["lostReason"] });
export type StageChangeInput = z.infer<typeof stageChangeSchema>;

/** A follow-up made from a rule offer: "Call back on..." or "Try again in 2 working days". */
export const ruleFollowUpSchema = z.object({
  kind: z.enum(["CALL", "EMAIL"]),
  dueDate: ymd,
  title: z.string().trim().min(1).max(200),
});

export const convertToEnquirySchema = z.object({
  description: z.string().trim().min(1, "Say what the enquiry is for.").max(4000),
  siteVisitDate: optionalYmd,
  contactId: optionalText(60),
});
export type ConvertToEnquiryInput = z.infer<typeof convertToEnquirySchema>;

export const bulkHotelProspectsSchema = z.object({ hotelPropertyIds: z.array(z.string().min(1).max(60)).min(1, "Pick at least one hotel.").max(500) });

// Settings -> Outreach.
export const outreachSettingsSchema = z.object({
  callAfterDays: z.coerce.number().int().min(1, "At least 1 working day").max(10, "At most 10 working days"),
  templates: z
    .array(
      z.object({
        key: z.string().trim().max(60).default(""),
        name: z.string().trim().min(1, "Every template needs a name").max(80),
        subject: z.string().trim().max(200),
        body: z.string().trim().min(1, "Every template needs some text").max(5000),
      }),
    )
    .max(20, "At most 20 templates"),
  targets: z.object({
    emails: z.number().int().min(1).max(9999).nullable(),
    calls: z.number().int().min(1).max(9999).nullable(),
    conversations: z.number().int().min(1).max(9999).nullable(),
    visits: z.number().int().min(1).max(9999).nullable(),
    converted: z.number().int().min(1).max(9999).nullable(),
  }),
});

// CSV import: rows as the browser mapped them (src/lib/prospect-import.ts),
// re-checked here -- the browser is never trusted for lengths or types.
const importText = (max: number) => z.string().trim().max(max).nullable().transform((v) => (v ? v : null));
export const importRowSchema = z.object({
  line: z.number().int().min(1),
  name: z.string().trim().max(160),
  type: z.enum(prospectTypes),
  town: importText(80),
  region: importText(80),
  postcode: importText(12).transform((v) => (v ? v.toUpperCase() : v)),
  website: importText(200).refine((v) => v == null || /^https?:\/\//i.test(v), "Website must start with http"),
  rooms: z.number().int().min(1).max(99999).nullable(),
  estimatedAnnualValue: z.number().min(0).max(9_999_999_999).nullable(),
  notes: importText(4000),
  contact: z
    .object({
      name: z.string().trim().min(1).max(120),
      role: importText(80),
      email: z.string().trim().toLowerCase().email().max(254).nullable(),
      phone: importText(40),
    })
    .nullable(),
  errors: z.array(z.string().max(300)).max(20),
  warnings: z.array(z.string().max(300)).max(20),
});
export const importRowsSchema = z.array(importRowSchema).min(1, "Nothing to import.").max(2000, "At most 2,000 rows at a time.");
export const importDecisionsSchema = z.array(z.enum(["add", "merge", "skip"]));
