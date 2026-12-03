// Phase 2B, section 2 -- which of the organisation's OWN Xero accounts and
// tax rates to pre-select in the mapping dropdowns before the owner has
// saved anything. Never invents a code: every result is one of the options
// Xero returned, or null when nothing suitable exists (the owner then
// picks). Pure, so scripts/check-xero-mapping-defaults.mjs proves it.

export type XeroAccountOption = { code: string; name: string; type: string; status: string; class: string };
export type XeroTaxRateOption = { taxType: string; name: string; status: string; canApplyToRevenue: boolean; effectiveRate: number };
export type XeroBrandingThemeOption = { brandingThemeId: string; name: string; sortOrder: number };

/** Revenue accounts that can take a sales invoice line: active, revenue class, and with a code (Xero line items reference accounts by code). */
export function salesAccountOptions(accounts: XeroAccountOption[]): XeroAccountOption[] {
  return accounts
    .filter((a) => a.status === "ACTIVE" && a.class === "REVENUE" && a.code.trim() !== "")
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/** The organisation's standard sales account: Xero's UK default chart calls it "Sales" with code 200. Falls back to an account named "Sales", then the first sales-type account. */
export function pickDefaultSalesAccount(accounts: XeroAccountOption[]): string | null {
  const options = salesAccountOptions(accounts);
  const byCode = options.find((a) => a.code === "200");
  if (byCode) return byCode.code;
  const byName = options.find((a) => /^sales$/i.test(a.name.trim()));
  if (byName) return byName.code;
  const salesType = options.find((a) => a.type === "SALES" || a.type === "REVENUE");
  return salesType?.code ?? null;
}

export function revenueTaxRateOptions(rates: XeroTaxRateOption[]): XeroTaxRateOption[] {
  return rates.filter((r) => r.status === "ACTIVE" && r.canApplyToRevenue);
}

/** "No VAT" for an organisation that isn't VAT registered -- Xero UK's TaxType NONE. */
export function pickDefaultNoVatTaxType(rates: XeroTaxRateOption[]): string | null {
  const options = revenueTaxRateOptions(rates);
  return options.find((r) => r.taxType === "NONE")?.taxType
    ?? options.find((r) => /no vat/i.test(r.name))?.taxType
    ?? null;
}

/** 20% (VAT on Income) -- Xero UK's TaxType OUTPUT2 -- only pre-selected, never assumed: the owner reviews it when VAT registration starts. */
export function pickDefaultVatTaxType(rates: XeroTaxRateOption[], vatRatePercent: number): string | null {
  const options = revenueTaxRateOptions(rates);
  return options.find((r) => r.taxType === "OUTPUT2" && Math.abs(r.effectiveRate - vatRatePercent) < 0.001)?.taxType
    ?? options.find((r) => Math.abs(r.effectiveRate - vatRatePercent) < 0.001 && /income|sales|output/i.test(r.name))?.taxType
    ?? null;
}

/** Reverse charge is deliberately NOT defaulted -- the brief has the owner choose it. This only narrows the dropdown to likely candidates first. */
export function reverseChargeCandidates(rates: XeroTaxRateOption[]): XeroTaxRateOption[] {
  const options = revenueTaxRateOptions(rates);
  const likely = options.filter((r) => /reverse/i.test(r.name) || /^DRCHARGE/.test(r.taxType));
  return [...likely, ...options.filter((r) => !likely.includes(r))];
}
