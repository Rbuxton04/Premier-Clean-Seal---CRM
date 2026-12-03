// Standalone proof of src/lib/xero/invoice-payload.ts (Phase 2B, section 4)
// -- the body sent to Xero for a domestic invoice and a commercial CIS
// invoice with a PO: number, reference, lines, accounts, tax, deposit
// line, no CIS line, status; plus the change fingerprint and date parsing.
// Run with: node --experimental-strip-types scripts/check-xero-invoice-payload.mjs
import { buildXeroInvoiceBody, invoiceContentHash, toXeroDate, taxTypeFor, parseXeroDate, expectedLineTotal } from "../src/lib/xero/invoice-payload.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const mapping = {
  labourAccountCode: "200",
  materialsAccountCode: "205",
  noVatTaxType: "NONE",
  vatTaxType: "OUTPUT2",
  reverseChargeTaxType: "DRCHARGESUPPLY20",
  sendStatus: "DRAFT",
  brandingThemeId: null,
};

// --- domestic: not VAT registered, deposit deducted ---------------------------
const domestic = {
  invoiceNumber: "#I-0042",
  poNumber: null,
  issuedAt: new Date("2026-12-02T10:15:00Z"),
  dueDate: new Date("2026-12-16T00:00:00Z"),
  contactId: "c-dom",
  vatApplied: false,
  reverseCharge: false,
  lines: [
    { description: "Reseal bath and shower (silicone)", quantity: 1, unitPrice: 240, total: 240, kind: "STANDARD", cisCategory: "LABOUR" },
    { description: "Less: deposit paid", quantity: 1, unitPrice: -60, total: -60, kind: "DEPOSIT_DEDUCTION", cisCategory: "LABOUR" },
  ],
};
{
  const r = buildXeroInvoiceBody(domestic, mapping);
  check("domestic: builds", r.ok, JSON.stringify(r));
  const b = r.body;
  check("domestic: ACCREC", b.Type === "ACCREC", b.Type);
  check("domestic: CRM number as InvoiceNumber", b.InvoiceNumber === "#I-0042", b.InvoiceNumber);
  check("domestic: no Reference when no PO", !("Reference" in b), b.Reference);
  check("domestic: contact", b.Contact.ContactID === "c-dom", JSON.stringify(b.Contact));
  check("domestic: dates as UK calendar dates", b.Date === "2026-12-02" && b.DueDate === "2026-12-16", `${b.Date} ${b.DueDate}`);
  check("domestic: tax-exclusive amounts", b.LineAmountTypes === "Exclusive", b.LineAmountTypes);
  check("domestic: Draft by default", b.Status === "DRAFT", b.Status);
  check("domestic: two lines", b.LineItems.length === 2, b.LineItems.length);
  check("domestic: labour line -> labour account, No VAT", b.LineItems[0].AccountCode === "200" && b.LineItems[0].TaxType === "NONE" && b.LineItems[0].UnitAmount === 240 && b.LineItems[0].Quantity === 1, JSON.stringify(b.LineItems[0]));
  check("domestic: deposit deduction as a NEGATIVE line", b.LineItems[1].UnitAmount === -60 && b.LineItems[1].Description === "Less: deposit paid", JSON.stringify(b.LineItems[1]));
  check("domestic: Xero line total = CRM subtotal (180)", expectedLineTotal(domestic.lines) === 180, expectedLineTotal(domestic.lines));
  check("domestic: no branding theme unless chosen", !("BrandingThemeID" in b), b.BrandingThemeID);
}

// --- commercial CIS invoice with a PO, labour + materials ---------------------------
const commercial = {
  invoiceNumber: "#I-0043",
  poNumber: "  PO-77812 ",
  issuedAt: new Date("2026-06-30T23:30:00Z"), // 00:30 BST on 1 July
  dueDate: new Date("2026-07-31T00:00:00Z"),
  contactId: "c-com",
  vatApplied: false,
  reverseCharge: false,
  lines: [
    { description: "Day rate (2 operatives x 3 days)", quantity: 6, unitPrice: 180, total: 1080, kind: "DAY_RATE", cisCategory: "LABOUR" },
    { description: "Sealant and primer", quantity: 12, unitPrice: 8.75, total: 105, kind: "STANDARD", cisCategory: "MATERIALS" },
  ],
};
{
  const r = buildXeroInvoiceBody(commercial, { ...mapping, sendStatus: "AUTHORISED", brandingThemeId: "theme-1" });
  check("commercial: builds", r.ok, JSON.stringify(r));
  const b = r.body;
  check("commercial: PO number as Reference (trimmed)", b.Reference === "PO-77812", b.Reference);
  check("commercial: issued 00:30 BST 1 July is dated 1 July", b.Date === "2026-07-01", b.Date);
  check("commercial: labour line -> 200", b.LineItems[0].AccountCode === "200" && b.LineItems[0].Quantity === 6 && b.LineItems[0].UnitAmount === 180, JSON.stringify(b.LineItems[0]));
  check("commercial: materials line -> 205", b.LineItems[1].AccountCode === "205" && b.LineItems[1].UnitAmount === 8.75, JSON.stringify(b.LineItems[1]));
  check("commercial: NO CIS deduction line -- goes at full value", b.LineItems.length === 2 && !b.LineItems.some((l) => /cis/i.test(l.Description)), JSON.stringify(b.LineItems));
  check("commercial: full value = 1185", expectedLineTotal(commercial.lines) === 1185, expectedLineTotal(commercial.lines));
  check("commercial: Approved when configured", b.Status === "AUTHORISED", b.Status);
  check("commercial: branding theme when chosen", b.BrandingThemeID === "theme-1", b.BrandingThemeID);
}

// --- tax type selection ------------------------------------------------------------
check("tax: not registered -> no-VAT rate", taxTypeFor({ vatApplied: false, reverseCharge: false }, mapping).taxType === "NONE", "NONE");
check("tax: VAT applied -> VAT rate", taxTypeFor({ vatApplied: true, reverseCharge: false }, mapping).taxType === "OUTPUT2", "OUTPUT2");
check("tax: reverse charge wins", taxTypeFor({ vatApplied: true, reverseCharge: true }, mapping).taxType === "DRCHARGESUPPLY20", "DRCHARGESUPPLY20");
{
  const r = buildXeroInvoiceBody({ ...domestic, vatApplied: true }, { ...mapping, vatTaxType: null });
  check("tax: VAT invoice with no VAT rate mapped -> refuses with a clear reason", !r.ok && r.problems.some((p) => /VAT invoices/.test(p)), JSON.stringify(r));
}
{
  const r = buildXeroInvoiceBody(commercial, { ...mapping, materialsAccountCode: null });
  check("accounts: materials line with no materials account -> refuses", !r.ok && r.problems.some((p) => /materials lines/.test(p)), JSON.stringify(r));
}
{
  const r = buildXeroInvoiceBody(domestic, { ...mapping, materialsAccountCode: null });
  check("accounts: labour-only invoice doesn't need the materials account", r.ok, JSON.stringify(r));
}
{
  const r = buildXeroInvoiceBody({ ...domestic, lines: [] }, mapping);
  check("no lines -> refuses", !r.ok, JSON.stringify(r));
}

// --- change fingerprint ---------------------------------------------------------------
{
  const a = buildXeroInvoiceBody(domestic, mapping);
  const b = buildXeroInvoiceBody(domestic, { ...mapping, sendStatus: "AUTHORISED" });
  check("hash: ignores Draft/Approved (approving in Xero isn't a CRM change)", a.hash === b.hash, `${a.hash} ${b.hash}`);
  const remapped = buildXeroInvoiceBody(domestic, { ...mapping, labourAccountCode: "260", noVatTaxType: "EXEMPTOUTPUT", brandingThemeId: "t2" });
  check("hash: ignores a mapping change (accounts/tax codes/branding)", remapped.hash === a.hash, `${remapped.hash} ${a.hash}`);
  const edited = buildXeroInvoiceBody({ ...domestic, lines: [{ ...domestic.lines[0], unitPrice: 250 }, domestic.lines[1]] }, mapping);
  check("hash: changes when a line changes", edited.hash !== a.hash, "same");
  const po = buildXeroInvoiceBody({ ...domestic, poNumber: "PO-1" }, mapping);
  check("hash: changes when the PO changes", po.hash !== a.hash, "same");
  check("hash: stable for identical input", buildXeroInvoiceBody(domestic, mapping).hash === a.hash && a.hash === invoiceContentHash(domestic), "unstable");
  const vat = buildXeroInvoiceBody({ ...domestic, vatApplied: true }, mapping);
  check("hash: changes when VAT mode changes", vat.hash !== a.hash, "same");
}

// --- dates -------------------------------------------------------------------------
check("toXeroDate: winter (GMT)", toXeroDate(new Date("2026-01-15T23:59:00Z")) === "2026-01-15", toXeroDate(new Date("2026-01-15T23:59:00Z")));
check("parseXeroDate: /Date(ms+0000)/", parseXeroDate("/Date(1764633600000+0000)/")?.toISOString() === "2025-12-02T00:00:00.000Z", parseXeroDate("/Date(1764633600000+0000)/")?.toISOString());
check("parseXeroDate: ISO", parseXeroDate("2026-12-03T00:00:00")?.getFullYear() === 2026, "iso");
check("parseXeroDate: junk -> null", parseXeroDate("nope") === null && parseXeroDate(undefined) === null, "null");

if (failed) {
  console.log("\nFAILED");
  process.exit(1);
}
console.log("\nAll invoice-payload checks passed.");
