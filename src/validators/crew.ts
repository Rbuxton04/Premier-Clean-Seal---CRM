import { z } from "zod";

// Phase 3 -- crew, working days, days off.

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

export const crewSettingsSchema = z.object({
  workingWeekdays: z.array(z.coerce.number().int().min(1).max(7)).min(1, "Pick at least one working day."),
  workingDayHours: z.coerce.number().min(1, "At least 1 hour.").max(24, "At most 24 hours."),
  countBankHolidays: z.boolean(),
  // Phase 3, section 4 -- optional planning reference lines; blank = none.
  planMetresPerManDay: z.coerce.number().positive("Must be more than 0.").max(100000).nullable(),
  planBathroomsPerManDay: z.coerce.number().positive("Must be more than 0.").max(1000).nullable(),
});

export const absenceKinds = ["HOLIDAY", "TRAINING", "UNAVAILABLE"] as const;
export const absenceKindLabels: Record<(typeof absenceKinds)[number], string> = {
  HOLIDAY: "Holiday",
  TRAINING: "Training",
  UNAVAILABLE: "Unavailable",
};

export const absenceSchema = z
  .object({
    userId: z.string().min(1, "Pick who."),
    startDate: isoDate,
    endDate: isoDate,
    kind: z.enum(absenceKinds),
    note: z.string().trim().max(200, "Keep the note short.").optional(),
  })
  .refine((v) => v.endDate >= v.startDate, { message: "The last day can't be before the first day.", path: ["endDate"] })
  .refine((v) => v.endDate <= addYear(v.startDate), { message: "Absences can be at most a year long.", path: ["endDate"] });

function addYear(d: string): string {
  const [y, m, day] = d.split("-");
  return `${Number(y) + 1}-${m}-${day}`;
}

export const weekdayLabels: Record<number, string> = { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" };
