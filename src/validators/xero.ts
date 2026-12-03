import { z } from "zod";

// Phase 2B -- Zod schemas for the Xero settings and actions.

const code = z.string().trim().max(50).nullable();

export const xeroSendStatuses = ["DRAFT", "AUTHORISED"] as const;
export const xeroSendModes = ["ON_CUSTOMER_SEND", "MANUAL"] as const;

export const xeroSendStatusLabels: Record<(typeof xeroSendStatuses)[number], string> = {
  DRAFT: "Draft -- you or your accountant approve it in Xero",
  AUTHORISED: "Approved -- goes straight in as awaiting payment",
};

export const xeroSendModeLabels: Record<(typeof xeroSendModes)[number], string> = {
  ON_CUSTOMER_SEND: "Automatically when I send the invoice to the customer",
  MANUAL: "Only when I click Send to Xero",
};

/** Section 2 -- the mapping form. */
export const xeroSettingsSchema = z.object({
  labourAccountCode: code,
  materialsAccountCode: code,
  noVatTaxType: code,
  vatTaxType: code,
  reverseChargeTaxType: code,
  sendStatus: z.enum(xeroSendStatuses),
  sendMode: z.enum(xeroSendModes),
  brandingThemeId: z.string().trim().max(100).nullable(),
});
export type XeroSettingsInput = z.infer<typeof xeroSettingsSchema>;
