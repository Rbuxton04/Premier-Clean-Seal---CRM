// Standalone proof of src/lib/xero/mapping-defaults.ts (Phase 2B, section 2)
// -- the pre-selected Xero accounts/tax rates. Fixtures follow the shapes
// of Xero's GET /Accounts and GET /TaxRates (UK Demo Company style).
// Run with: node --experimental-strip-types scripts/check-xero-mapping-defaults.mjs
import {
  salesAccountOptions, pickDefaultSalesAccount, pickDefaultNoVatTaxType, pickDefaultVatTaxType,
  reverseChargeCandidates, revenueTaxRateOptions,
} from "../src/lib/xero/mapping-defaults.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const acc = (code, name, type, cls = "REVENUE", status = "ACTIVE") => ({ code, name, type, class: cls, status });
const ukChart = [
  acc("090", "Business Bank Account", "BANK", "ASSET"),
  acc("200", "Sales", "REVENUE"),
  acc("260", "Other Revenue", "REVENUE"),
  acc("270", "Interest Income", "OTHERINCOME"),
  acc("310", "Cost of Goods Sold", "DIRECTCOSTS", "EXPENSE"),
  acc("205", "Sales - Materials", "SALES", "REVENUE", "ARCHIVED"),
];

check("salesAccountOptions: revenue + active only", salesAccountOptions(ukChart).map((a) => a.code).join(",") === "200,260,270", salesAccountOptions(ukChart).map((a) => a.code).join(","));
check("default sales account: code 200 when present", pickDefaultSalesAccount(ukChart) === "200", pickDefaultSalesAccount(ukChart));
check("default sales account: an account named Sales when 200 is missing", pickDefaultSalesAccount([acc("4000", "Sales", "SALES"), acc("4010", "Other", "REVENUE")]) === "4000", "4000");
check("default sales account: archived 200 is ignored", pickDefaultSalesAccount([acc("200", "Sales", "REVENUE", "REVENUE", "ARCHIVED"), acc("210", "Services", "REVENUE")]) === "210", "210");
check("default sales account: none -> null", pickDefaultSalesAccount([acc("090", "Bank", "BANK", "ASSET")]) === null, "null");
check("default sales account: accounts with no code are skipped", pickDefaultSalesAccount([acc("", "Sales", "REVENUE")]) === null, "null");

const rate = (taxType, name, effectiveRate, canApplyToRevenue = true, status = "ACTIVE") => ({ taxType, name, effectiveRate, canApplyToRevenue, status });
const ukRates = [
  rate("INPUT2", "20% (VAT on Expenses)", 20, false),
  rate("OUTPUT2", "20% (VAT on Income)", 20),
  rate("RROUTPUT", "5% (VAT on Income)", 5),
  rate("ZERORATEDOUTPUT", "Zero Rated Income", 0),
  rate("EXEMPTOUTPUT", "Exempt Income", 0),
  rate("NONE", "No VAT", 0),
  rate("DRCHARGESUPPLY20", "Domestic Reverse Charge @ 20% (VAT on Income)", 0),
  rate("OLDRATE", "17.5% (old)", 17.5, true, "DELETED"),
];

check("revenue tax rates: excludes expense-only and deleted", revenueTaxRateOptions(ukRates).every((r) => r.taxType !== "INPUT2" && r.taxType !== "OLDRATE"), "filter");
check("default no-VAT: NONE", pickDefaultNoVatTaxType(ukRates) === "NONE", pickDefaultNoVatTaxType(ukRates));
check("default no-VAT: by name when the code differs", pickDefaultNoVatTaxType([rate("NOVAT1", "No VAT", 0)]) === "NOVAT1", "NOVAT1");
check("default no-VAT: never falls back to zero-rated (different VAT meaning)", pickDefaultNoVatTaxType([rate("ZERORATEDOUTPUT", "Zero Rated Income", 0)]) === null, "null");
check("default VAT: OUTPUT2 at 20%", pickDefaultVatTaxType(ukRates, 20) === "OUTPUT2", pickDefaultVatTaxType(ukRates, 20));
check("default VAT: no match for a rate Xero doesn't have -> null", pickDefaultVatTaxType(ukRates, 15) === null, pickDefaultVatTaxType(ukRates, 15));
check("reverse charge: domestic reverse charge listed first, but nothing auto-chosen", reverseChargeCandidates(ukRates)[0].taxType === "DRCHARGESUPPLY20", reverseChargeCandidates(ukRates)[0].taxType);

if (failed) {
  console.log("\nFAILED");
  process.exit(1);
}
console.log("\nAll mapping-defaults checks passed.");
