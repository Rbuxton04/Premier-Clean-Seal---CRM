import { z } from "zod";
import { sectors } from "@/lib/sector";

export const propertyTypes = ["RESIDENTIAL", "COMMERCIAL", "HOTEL", "OFFICE", "HOSPITAL", "OTHER"] as const;

export const propertySchema = z.object({
  addressLine1: z.string().min(1, "Address is required"),
  addressLine2: z.string().optional(),
  city: z.string().optional(),
  postcode: z.string().min(1, "Postcode is required"),
  propertyType: z.enum(propertyTypes).default("RESIDENTIAL"),
  notes: z.string().optional(),
});

export const customerSchema = z.object({
  name: z.string().min(1, "Name is required"),
  company: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email("Enter a valid email").optional().or(z.literal("")),
  notes: z.string().optional(),
  marketingEmail: z.boolean().default(false),
  marketingSms: z.boolean().default(false),
  // Phase 2A, section 3.
  poRequired: z.boolean().default(false),
  // Phase 2A, section 4.
  cisContractor: z.boolean().default(false),
  // Phase 2A, section 5. paymentTermsDays null means "use the sector default".
  paymentTermsDays: z.coerce.number().int().min(0).max(365).nullable().default(null),
  paymentTermsEndOfMonth: z.boolean().default(false),
  doNotChase: z.boolean().default(false),
});

// Sector is only on the CREATE path here -- editing it afterwards goes
// through its own changeCustomerSectorAction (the "also change N open
// quotes and jobs" cascade offer + its own audit entry), not the general
// edit form, so it's deliberately not part of the plain customerSchema
// above that updateCustomerAction still uses unchanged.
export const customerCreateSchema = customerSchema.extend({
  sector: z.enum(sectors),
});

export const changeCustomerSectorSchema = z.object({
  sector: z.enum(sectors),
  cascade: z.boolean().default(false),
});

export type CustomerInput = z.infer<typeof customerSchema>;
export type CustomerCreateInput = z.infer<typeof customerCreateSchema>;
export type ChangeCustomerSectorInput = z.infer<typeof changeCustomerSectorSchema>;
export type PropertyInput = z.infer<typeof propertySchema>;

export const propertyTypeLabels: Record<(typeof propertyTypes)[number], string> = {
  RESIDENTIAL: "Residential",
  COMMERCIAL: "Commercial",
  HOTEL: "Hotel",
  OFFICE: "Office",
  HOSPITAL: "Hospital",
  OTHER: "Other",
};
