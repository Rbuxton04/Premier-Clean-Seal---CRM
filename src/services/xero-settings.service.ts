import type { XeroSendMode, XeroSendStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID, getOrgSettings } from "@/lib/settings";
import {
  salesAccountOptions, revenueTaxRateOptions, reverseChargeCandidates,
  pickDefaultSalesAccount, pickDefaultNoVatTaxType, pickDefaultVatTaxType,
  type XeroAccountOption, type XeroTaxRateOption, type XeroBrandingThemeOption,
} from "@/lib/xero/mapping-defaults";
import { xeroRequest, describeXeroError } from "@/services/xero-api.service";
import type { XeroSettingsInput } from "@/validators/xero";

// Phase 2B, section 2 -- the mapping between CRM invoices and the
// connected Xero organisation's own accounts/tax rates/branding themes.

export type XeroSettingsView = {
  saved: boolean;
  labourAccountCode: string | null;
  materialsAccountCode: string | null;
  noVatTaxType: string | null;
  vatTaxType: string | null;
  reverseChargeTaxType: string | null;
  sendStatus: XeroSendStatus;
  sendMode: XeroSendMode;
  brandingThemeId: string | null;
  savedWithVatRegistered: boolean | null;
  updatedAt: Date | null;
};

export type XeroMappingOptions = {
  accounts: XeroAccountOption[];
  taxRates: XeroTaxRateOption[];
  reverseChargeRates: XeroTaxRateOption[];
  brandingThemes: XeroBrandingThemeOption[];
  /** What the form pre-selects for anything not saved yet -- always one of the options above, or null. */
  defaults: { salesAccountCode: string | null; noVatTaxType: string | null; vatTaxType: string | null };
};

export type XeroMappingOptionsResult = { ok: true; options: XeroMappingOptions } | { ok: false; message: string };

const DEFAULTS: Omit<XeroSettingsView, "saved" | "updatedAt"> = {
  labourAccountCode: null,
  materialsAccountCode: null,
  noVatTaxType: null,
  vatTaxType: null,
  reverseChargeTaxType: null,
  sendStatus: "DRAFT",
  sendMode: "ON_CUSTOMER_SEND",
  brandingThemeId: null,
  savedWithVatRegistered: null,
};

export async function getXeroSettings(): Promise<XeroSettingsView> {
  const row = await db.xeroSettings.findUnique({ where: { organisationId: ORG_ID } });
  if (!row) return { ...DEFAULTS, saved: false, updatedAt: null };
  return {
    saved: true,
    labourAccountCode: row.labourAccountCode,
    materialsAccountCode: row.materialsAccountCode,
    noVatTaxType: row.noVatTaxType,
    vatTaxType: row.vatTaxType,
    reverseChargeTaxType: row.reverseChargeTaxType,
    sendStatus: row.sendStatus,
    sendMode: row.sendMode,
    brandingThemeId: row.brandingThemeId,
    savedWithVatRegistered: row.savedWithVatRegistered,
    updatedAt: row.updatedAt,
  };
}

/** True when VAT registration has changed since the mapping was saved (or VAT registered with no VAT rate chosen) -- the card then asks for a review. */
export function taxMappingNeedsReview(settings: XeroSettingsView, vatRegistered: boolean): boolean {
  if (!settings.saved) return false;
  if (settings.savedWithVatRegistered !== null && settings.savedWithVatRegistered !== vatRegistered) return true;
  return vatRegistered && !settings.vatTaxType;
}

export async function saveXeroSettings(input: XeroSettingsInput, userId: string | null): Promise<{ before: XeroSettingsView }> {
  const before = await getXeroSettings();
  const org = await getOrgSettings();
  const data = { ...input, savedWithVatRegistered: org.vatRegistered, updatedById: userId };
  await db.xeroSettings.upsert({
    where: { organisationId: ORG_ID },
    update: data,
    create: { organisationId: ORG_ID, ...data },
  });
  return { before };
}

type XeroAccountsResponse = { Accounts?: Array<Record<string, unknown>> };
type XeroTaxRatesResponse = { TaxRates?: Array<Record<string, unknown>> };
type XeroBrandingThemesResponse = { BrandingThemes?: Array<Record<string, unknown>> };

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

/** Three light GETs for the dropdowns -- only on the Admin's settings page, never on a schedule. */
export async function loadXeroMappingOptions(vatRatePercent: number): Promise<XeroMappingOptionsResult> {
  try {
    const [accountsRes, ratesRes, themesRes] = await Promise.all([
      xeroRequest<XeroAccountsResponse>("/Accounts"),
      xeroRequest<XeroTaxRatesResponse>("/TaxRates"),
      xeroRequest<XeroBrandingThemesResponse>("/BrandingThemes"),
    ]);
    const allAccounts: XeroAccountOption[] = (accountsRes.Accounts ?? []).map((a) => ({
      code: str(a.Code), name: str(a.Name), type: str(a.Type), status: str(a.Status), class: str(a.Class),
    }));
    const allRates: XeroTaxRateOption[] = (ratesRes.TaxRates ?? []).map((r) => ({
      taxType: str(r.TaxType), name: str(r.Name), status: str(r.Status),
      canApplyToRevenue: r.CanApplyToRevenue === true || r.CanApplyToRevenue === "true",
      effectiveRate: Number(r.EffectiveRate ?? r.DisplayTaxRate ?? 0),
    }));
    const brandingThemes: XeroBrandingThemeOption[] = (themesRes.BrandingThemes ?? [])
      .map((t) => ({ brandingThemeId: str(t.BrandingThemeID), name: str(t.Name), sortOrder: Number(t.SortOrder ?? 0) }))
      .filter((t) => t.brandingThemeId)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    return {
      ok: true,
      options: {
        accounts: salesAccountOptions(allAccounts),
        taxRates: revenueTaxRateOptions(allRates),
        reverseChargeRates: reverseChargeCandidates(allRates),
        brandingThemes,
        defaults: {
          salesAccountCode: pickDefaultSalesAccount(allAccounts),
          noVatTaxType: pickDefaultNoVatTaxType(allRates),
          vatTaxType: pickDefaultVatTaxType(allRates, vatRatePercent),
        },
      },
    };
  } catch (err) {
    return { ok: false, message: describeXeroError(err) };
  }
}
