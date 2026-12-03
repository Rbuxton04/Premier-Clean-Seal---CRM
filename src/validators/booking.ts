import { z } from "zod";

// Phase 3, section 2 -- inputs for the Crew & days panel and the calendar.

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM.");
const userIdOrTbc = z.string().min(1).nullable();

export const addRunSchema = z.object({
  jobId: z.string().min(1),
  start: isoDate,
  count: z.coerce.number().int().min(1, "At least 1 day.").max(60, "At most 60 days."),
  userIds: z.array(z.string().min(1)).max(30),
});

export const addBookingSchema = z.object({ jobId: z.string().min(1), date: isoDate, userId: userIdOrTbc });

export const moveBookingSchema = z.object({ bookingId: z.string().min(1), date: isoDate, userId: userIdOrTbc, copy: z.boolean().default(false) });

export const shiftJobSchema = z.object({ jobId: z.string().min(1), days: z.coerce.number().int().min(-260).max(260).refine((n) => n !== 0, "Choose a number of working days.") });

export const sameCrewSchema = z.object({ jobId: z.string().min(1), userIds: z.array(z.string().min(1)).max(30) });

export const dayTimesSchema = z
  .object({ jobId: z.string().min(1), date: isoDate, startTime: hhmm.nullable(), endTime: hhmm.nullable() })
  .refine((v) => !v.startTime || !v.endTime || v.endTime > v.startTime, { message: "Finish must be after start.", path: ["endTime"] });

export const setLeadSchema = z.object({ jobId: z.string().min(1), userId: z.string().min(1) });
