import { z } from "zod";
import { isValidReviewLink } from "@/lib/review-math";

// Phase 4A, section 5 -- Settings -> Reviews.
export const reviewSettingsSchema = z
  .object({
    reviewLink: z
      .string()
      .trim()
      .max(500)
      .transform((v) => v || null)
      .refine((v) => v === null || isValidReviewLink(v), "Enter the full review link, starting https://"),
    delayDays: z.coerce.number().int().min(0, "0 or more days.").max(60, "At most 60 days."),
    emailSubject: z.string().trim().min(1, "The email needs a subject.").max(200),
    emailBody: z.string().trim().min(1, "The email needs a message.").max(4000).refine((v) => v.includes("{link}"), "Put {link} in the email so the customer can reach the review page."),
    smsBody: z
      .string()
      .trim()
      .max(320, "Keep the text under 320 characters.")
      .optional()
      .nullable()
      .transform((v) => v || null)
      .refine((v) => v === null || v.includes("{link}"), "Put {link} in the text message."),
    reminderEnabled: z.boolean(),
    domestic: z.boolean(),
    commercial: z.boolean(),
  })
  .refine((v) => !(v.domestic || v.commercial) || v.reviewLink, { message: "Add your review link before switching review requests on.", path: ["reviewLink"] });
