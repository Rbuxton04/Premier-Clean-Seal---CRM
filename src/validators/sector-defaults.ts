import { z } from "zod";

// Sector Phase 1, section 5. Nullable fields arrive from a form as an empty
// string, not absent -- the action converts "" to null itself (meaning
// "fall back to the org-wide default" / "no prefill") before this schema
// ever sees it, so every field below is required-but-nullable, not optional.
export const sectorDefaultsSchema = z.object({
  quoteTerms: z.string().max(4000).nullable(),
  depositPercent: z.number().min(0).max(100).nullable(),
  invoiceDueDays: z.number().int().min(0).max(120),
  warrantyMonths: z.number().int().min(1).max(120).nullable(),
  reminderMonths: z.number().int().min(1).max(120).nullable(),
  marketingRemindersEnabled: z.boolean(),
});

export type SectorDefaultsFormInput = z.infer<typeof sectorDefaultsSchema>;
