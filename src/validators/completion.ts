import { z } from "zod";

export const applicationAreas = [
  "INTERNAL",
  "EXTERNAL",
  "BATHROOM",
  "ENSUITE",
  "KITCHEN",
  "WINDOW",
  "EXPANSION_JOINT",
] as const;

export const applicationAreaLabels: Record<(typeof applicationAreas)[number], string> = {
  INTERNAL: "Internal (other)",
  EXTERNAL: "External",
  BATHROOM: "Bathroom",
  ENSUITE: "Ensuite",
  KITCHEN: "Kitchen",
  WINDOW: "Window",
  EXPANSION_JOINT: "Expansion joint",
};

export const photoCategories = ["BEFORE", "DURING", "AFTER"] as const;
export const photoCategoryLabels: Record<(typeof photoCategories)[number], string> = {
  BEFORE: "Before",
  DURING: "During",
  AFTER: "After",
};

export const materialUsageSchema = z.object({
  productId: z.string().optional(),
  productText: z.string().min(1, "Product is required"),
  colour: z.string().min(1, "Colour is required"),
  applicationArea: z.enum(applicationAreas),
  batchNumber: z.string().optional(),
  quantityUsed: z.coerce.number().positive("Quantity must be greater than 0"),
  unit: z.string().min(1).default("tubes"),
  cost: z.coerce.number().nonnegative().optional(),
});
export type MaterialUsageInput = z.infer<typeof materialUsageSchema>;

// Photos/signature are uploaded directly from the browser to R2 (see
// completion-wizard.tsx) before this form is submitted — the server action
// only ever receives the resulting R2 URLs, never raw file bytes.
export const completionPhotoSchema = z.object({
  category: z.enum(photoCategories),
  url: z.string().min(1),
  mimeType: z.string().min(1).default("image/jpeg"),
  sizeBytes: z.coerce.number().int().nonnegative().default(0),
});
export type CompletionPhotoInput = z.infer<typeof completionPhotoSchema>;

// Phase 3, section 3 -- "Who worked and for how long": one row per
// operative per day. Optional so a job with no crew can still complete; a
// job completed with no rows shows "Labour not recorded".
export const labourRowSchema = z.object({
  userId: z.string().min(1, "Choose an operative"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
  hours: z.coerce.number().positive("Hours must be more than 0").max(24, "At most 24 hours"),
  note: z.string().max(500).optional(),
  source: z.enum(["PLANNED", "MY_DAY", "MANUAL"]).optional(),
});
export type LabourRowInput = z.infer<typeof labourRowSchema>;
export const labourRowsSchema = z.array(labourRowSchema).max(500);

export const completionFormSchema = z.object({
  materials: z.array(materialUsageSchema).min(1, "Add at least one material used"),
  metresInstalled: z.coerce.number().nonnegative().optional(),
  actualStart: z.coerce.date().optional(),
  actualEnd: z.coerce.date().optional(),
  completionNotes: z.string().optional(),
  satisfactionRating: z.coerce.number().int().min(1).max(5).optional(),
  signatureUrl: z.string().optional(),
  photos: z.array(completionPhotoSchema).optional(),
  labour: labourRowsSchema.optional(),
});
export type CompletionInput = z.infer<typeof completionFormSchema>;
