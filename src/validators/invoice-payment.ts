import { z } from "zod";

export const paymentMethods = ["BANK_TRANSFER", "CARD", "CASH", "CHEQUE", "OTHER"] as const;
export const paymentMethodLabels: Record<(typeof paymentMethods)[number], string> = {
  BANK_TRANSFER: "Bank transfer",
  CARD: "Card",
  CASH: "Cash",
  CHEQUE: "Cheque",
  OTHER: "Other",
};

// Phase 2A, section 1. cisDeducted stays in the schema from the start
// (the InvoicePayment model has it from section 1) but the Record payment
// form only shows that field once an invoice has cisApplies (section 4) --
// until then it's always submitted as 0.
export const recordPaymentSchema = z.object({
  amount: z.coerce.number().positive("Enter an amount greater than zero"),
  cisDeducted: z.coerce.number().min(0).default(0),
  paidOn: z.coerce.date(),
  method: z.enum(paymentMethods),
  reference: z.string().max(200).optional(),
});

export const markPaidSchema = z.object({
  paidOn: z.coerce.date(),
  method: z.enum(paymentMethods),
});

export const bulkMarkPaidSchema = z.object({
  invoiceIds: z.array(z.string().min(1)).min(1, "Select at least one invoice"),
  paidOn: z.coerce.date(),
  method: z.enum(paymentMethods),
});

// Phase 2A, section 2.
export const lineItemKinds = ["STANDARD", "DAY_RATE", "DEPOSIT_DEDUCTION"] as const;
export const cisCategories = ["LABOUR", "MATERIALS"] as const;
export const cisCategoryLabels: Record<(typeof cisCategories)[number], string> = { LABOUR: "Labour", MATERIALS: "Materials" };

export const lineItemSchema = z.object({
  description: z.string().min(1, "Enter a description").max(300),
  quantity: z.coerce.number().positive("Enter a quantity greater than zero"),
  unit: z.string().min(1).max(30),
  unitPrice: z.coerce.number(),
  cisCategory: z.enum(cisCategories).default("LABOUR"),
});

export const unlockInvoiceSchema = z.object({
  reason: z.string().min(1, "Enter a reason").max(300),
});
