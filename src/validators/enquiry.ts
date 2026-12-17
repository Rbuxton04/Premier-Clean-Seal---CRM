import { z } from "zod";
import { propertyTypes } from "@/validators/customer";
import { sectors } from "@/lib/sector";
import { publicHeardOptions } from "@/lib/lead-source";

export const workTypes = [
  "BATHROOM",
  "KITCHEN",
  "SHOWER",
  "EXTERNAL_WINDOWS",
  "EXPANSION_JOINTS",
  "FIRE_SEALANT",
  "CUT_OUT_RESEAL",
  "NEW_SILICONE",
  "OTHER",
] as const;

export const workTypeLabels: Record<(typeof workTypes)[number], string> = {
  BATHROOM: "Bathroom",
  KITCHEN: "Kitchen",
  SHOWER: "Shower",
  EXTERNAL_WINDOWS: "External windows",
  EXPANSION_JOINTS: "Expansion joints",
  FIRE_SEALANT: "Fire sealant",
  CUT_OUT_RESEAL: "Cut out & reseal",
  NEW_SILICONE: "New silicone",
  OTHER: "Other",
};

export const contactMethods = ["PHONE", "EMAIL", "SMS", "WHATSAPP"] as const;
export const contactMethodLabels: Record<(typeof contactMethods)[number], string> = {
  PHONE: "Phone",
  EMAIL: "Email",
  SMS: "SMS",
  WHATSAPP: "WhatsApp",
};

export const priorities = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export const priorityLabels: Record<(typeof priorities)[number], string> = {
  LOW: "Low",
  NORMAL: "Normal",
  HIGH: "High",
  URGENT: "Urgent",
};
export const priorityDotClass: Record<(typeof priorities)[number], string> = {
  LOW: "bg-slate-400",
  NORMAL: "bg-sky-500",
  HIGH: "bg-amber-500",
  URGENT: "bg-red-600",
};

export const enquiryStages = [
  "NEW",
  "CONTACTED",
  "SITE_VISIT_BOOKED",
  "QUOTED",
  "WAITING_DECISION",
  "ACCEPTED",
  "REJECTED",
  "BOOKED",
  "COMPLETED",
  "FOLLOW_UP",
] as const;

export const enquiryStageLabels: Record<(typeof enquiryStages)[number], string> = {
  NEW: "New Enquiry",
  CONTACTED: "Contacted",
  SITE_VISIT_BOOKED: "Site Visit Booked",
  QUOTED: "Quoted",
  WAITING_DECISION: "Waiting Decision",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
  BOOKED: "Booked",
  COMPLETED: "Completed",
  FOLLOW_UP: "Follow-up",
};

// Descriptor for a file already uploaded to Supabase Storage (or, until
// storage is configured, this array is simply always empty — see
// src/lib/storage/supabase.ts). url/thumbnailUrl are storage PATHS (e.g.
// "uploads/1730-photo.jpg"), not full URLs -- the bucket is private, so
// these are resolved to a signed, viewable URL later via getFileUrl(), same
// as media.ts/completion.ts. A `.url()` check here would reject every real
// upload.
export const uploadedFileSchema = z.object({
  url: z.string().min(1),
  thumbnailUrl: z.string().min(1).optional(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative().default(0),
  kind: z.enum(["PHOTO", "VIDEO"]),
});

export const publicEnquirySchema = z.object({
  name: z.string().min(1, "Name is required"),
  company: z.string().optional(),
  phone: z.string().min(1, "Phone is required"),
  email: z.string().email("Enter a valid email"),
  addressText: z.string().min(1, "Address is required"),
  postcode: z.string().min(1, "Postcode is required"),
  propertyType: z.enum(propertyTypes).default("RESIDENTIAL"),
  workTypes: z.array(z.enum(workTypes)).min(1, "Select at least one type of work"),
  description: z.string().min(1, "Please describe the work"),
  preferredContact: z.enum(contactMethods).default("PHONE"),
  preferredDate: z.coerce.date().optional(),
  consentGiven: z.boolean().refine((v) => v === true, { message: "Consent is required to submit this form" }),
  files: z.array(uploadedFileSchema).default([]),
  // Phase 4A, section 2 -- optional "How did you hear about us?".
  heardAbout: z.enum(publicHeardOptions).optional(),
  referrerName: z.string().trim().max(120, "Keep the name under 120 characters").optional(),
});

export type PublicEnquiryInput = z.infer<typeof publicEnquirySchema>;
export type UploadedFileInput = z.infer<typeof uploadedFileSchema>;

// Anti-bot fields carried alongside the enquiry payload but never persisted.
export const publicEnquiryRequestSchema = publicEnquirySchema.extend({
  website: z.string().optional(), // honeypot — real users never fill this in; route checks it's empty
  formRenderedAt: z.number().int().positive(),
});

export const enquiryFieldsSchema = z.object({
  stage: z.enum(enquiryStages).optional(),
  priority: z.enum(priorities).optional(),
  assignedToId: z.string().optional(),
  estimatedValue: z.coerce.number().nonnegative().optional(),
  sector: z.enum(sectors).optional(),
});

export type EnquiryFieldsInput = z.infer<typeof enquiryFieldsSchema>;

// Phase 4A, section 2 -- the Source panel on the enquiry page.
const optionalId = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));
export const enquirySourceSchema = z.object({
  leadSourceId: optionalId,
  referralPartnerId: optionalId,
  referredByCustomerId: optionalId,
  referrerName: z.string().trim().max(120).optional().nullable().transform((v) => v || null),
});

// Phase 4B, section 4 -- the Tender panel on a commercial enquiry.
const tenderText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
export const tenderSchema = z
  .object({
    isTender: z.boolean(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.").optional().nullable().or(z.literal("")).transform((v) => v || null),
    dueTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 12:00.").optional().nullable().or(z.literal("")).transform((v) => v || null),
    reference: tenderText(120),
    portal: tenderText(200),
  })
  .refine((v) => !v.isTender || v.dueDate != null, { message: "Enter the tender's due date.", path: ["dueDate"] });
export type TenderInput = z.infer<typeof tenderSchema>;

export const tenderSubmitSchema = z.object({ stage: z.enum(["QUOTED", "WAITING_DECISION"]) });
