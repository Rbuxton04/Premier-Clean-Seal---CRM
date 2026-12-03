// Standalone proof of src/lib/xero/existing-invoice-match.ts (Phase 2B,
// section 4.6) -- matching old CRM invoices to invoices already in Xero.
// Run with: node --experimental-strip-types scripts/check-xero-existing-invoice-match.mjs
import { planInvoiceLinks, normaliseInvoiceNumber } from "../src/lib/xero/existing-invoice-match.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const crm = (id, invoiceNumber, amount, customerXeroContactId = null, customerName = "Cust") => ({ id, invoiceNumber, amount, customerXeroContactId, customerName });
const xero = (invoiceId, invoiceNumber, contactId, total, status = "AUTHORISED", contactName = "Xero Cust") => ({ invoiceId, invoiceNumber, contactId, total, status, contactName });

const plan = planInvoiceLinks(
  [
    crm("a", "#I-0001", 100, "x-c1"),
    crm("b", "#I-0002", 250),
    crm("c", "#I-0003", 99),
    crm("d", "#I-0004", 50, "x-c9"),
    crm("e", "#I-0005", 75),
    crm("f", "#I-0006", 10),
    crm("g", "#i-0007 ", 20, "x-c1"),
  ],
  [
    xero("X1", "#I-0001", "x-c1", 100),
    xero("X2", "#I-0002", "x-c2", 250, "PAID"),
    xero("X3", "#I-0003", "x-c3", 100),
    xero("X4", "#I-0004", "x-c4", 50),
    xero("X5a", "#I-0005", "x-c5", 75),
    xero("X5b", "#I-0005", "x-c6", 75),
    xero("X6", "#I-0006", "x-c7", 10, "VOIDED"),
    xero("X7", "#I-0007", "x-c1", 20),
  ]
);
const m = (id) => plan.matches.find((x) => x.crm.id === id);

check("same number + same contact + same total -> confident (pre-ticked)", m("a")?.confident === true && m("a").xero.invoiceId === "X1", JSON.stringify(m("a")));
check("customer not linked yet -> confident, with a note that the contact gets linked too", m("b")?.confident === true && m("b").notes.some((n) => n.includes("also links")), JSON.stringify(m("b")));
check("totals differ -> shown but NOT pre-ticked", m("c")?.confident === false && m("c").notes.some((n) => n.includes("Totals differ")), JSON.stringify(m("c")));
check("contact disagrees -> shown but NOT pre-ticked", m("d")?.confident === false && m("d").notes.some((n) => n.includes("different Xero contact")), JSON.stringify(m("d")));
check("same number on two live Xero invoices -> ambiguous, never matched", plan.ambiguous.some((a) => a.crm.id === "e" && a.xero.length === 2) && !m("e"), JSON.stringify(plan.ambiguous));
check("voided Xero invoice ignored -> unmatched", plan.unmatched.some((u) => u.id === "f") && !m("f"), JSON.stringify(plan.unmatched));
check("number compare ignores case and spaces", m("g")?.xero.invoiceId === "X7" && m("g").confident, JSON.stringify(m("g")));
check("normaliseInvoiceNumber", normaliseInvoiceNumber(" #i- 0001 ") === "#I-0001", normaliseInvoiceNumber(" #i- 0001 "));
{
  const p = planInvoiceLinks([crm("h", "#I-0100", 5, "x-c1")], [xero("Y1", "#I-0100", "x-c1", 5), xero("Y2", "#I-0100", "x-c2", 5)]);
  check("duplicate number but only one for the linked contact -> that one, confident", p.matches[0]?.xero.invoiceId === "Y1" && p.matches[0].confident && p.ambiguous.length === 0, JSON.stringify(p));
}

if (failed) {
  console.log("\nFAILED");
  process.exit(1);
}
console.log("\nAll existing-invoice-match checks passed.");
