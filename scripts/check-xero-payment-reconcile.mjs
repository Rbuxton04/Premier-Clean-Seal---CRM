// Standalone proof of src/lib/xero/payment-reconcile.ts (Phase 2B, section 5)
// -- turning a Xero invoice's Payments / CreditNotes / Overpayments /
// Prepayments into InvoicePayment rows: idempotent re-runs, edits, deleted
// payments soft-deleted, CIS shortfall within GBP 1 recorded as cisDeducted,
// anything else flagged. Fixtures follow Xero's GET /Invoices JSON shape.
// Run with: node --experimental-strip-types scripts/check-xero-payment-reconcile.mjs
import { parseXeroInvoiceSnapshot, reconcileXeroPayments } from "../src/lib/xero/payment-reconcile.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

const D = (iso) => `/Date(${Date.parse(iso)}+0000)/`;
const inv = (extra) => ({ InvoiceID: "inv-1", Status: "AUTHORISED", Total: 1200, AmountDue: 1200, UpdatedDateUTC: D("2026-11-20T10:00:00Z"), Payments: [], CreditNotes: [], Overpayments: [], Prepayments: [], ...extra });
const pay = (id, amount, date = "2026-11-15T00:00:00Z", status = "AUTHORISED") => ({ PaymentID: id, Amount: amount, Date: D(date), Status: status, Reference: `ref ${id}` });
const noCis = { cisApplies: false, cisDeductionExpected: null };
const asExisting = (plan) => plan.desired.map((d, i) => ({ id: `row-${i}`, xeroPaymentId: d.xeroPaymentId, amount: d.amount, cisDeducted: d.cisDeducted, paidOn: d.paidOn, deletedAt: null }));

// --- parsing --------------------------------------------------------------
{
  const s = parseXeroInvoiceSnapshot(inv({ Payments: [pay("p1", 500), pay("p2", 100, undefined, "DELETED")], CreditNotes: [{ CreditNoteID: "c1", CreditNoteNumber: "CN-1", AppliedAmount: 50, Date: D("2026-11-16T00:00:00Z") }], Overpayments: [{ OverpaymentID: "o1", AppliedAmount: 20, Date: D("2026-11-17T00:00:00Z") }], Prepayments: [{ PrepaymentID: "x1", AppliedAmount: 0 }] }));
  check("parse: /Date(ms)/ dates", s.lines[0].date.toISOString() === "2026-11-15T00:00:00.000Z", s.lines[0].date.toISOString());
  check("parse: deleted payment and zero-applied prepayment dropped", s.lines.length === 3, JSON.stringify(s.lines.map((l) => l.xeroPaymentId)));
  check("parse: prefixes cn:/op:", s.lines.some((l) => l.xeroPaymentId === "cn:c1") && s.lines.some((l) => l.xeroPaymentId === "op:o1"), JSON.stringify(s.lines.map((l) => l.xeroPaymentId)));
}

// --- basic payments, idempotency -----------------------------------------
{
  const snap = parseXeroInvoiceSnapshot(inv({ AmountDue: 700, Payments: [pay("p1", 500)] }));
  const first = reconcileXeroPayments(snap, [], noCis);
  check("part payment: one row created", first.create.length === 1 && first.create[0].amount === 500 && first.create[0].method === "BANK_TRANSFER", JSON.stringify(first));
  check("part payment: no flag", first.flag === null, first.flag);
  const again = reconcileXeroPayments(snap, asExisting(first), noCis);
  check("re-run: nothing to create/update/remove (idempotent)", again.create.length === 0 && again.update.length === 0 && again.remove.length === 0, JSON.stringify(again));
}
{
  const before = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ AmountDue: 700, Payments: [pay("p1", 500)] })), [], noCis);
  const existing = asExisting(before);
  const edited = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ AmountDue: 750, Payments: [pay("p1", 450)] })), existing, noCis);
  check("payment amount edited in Xero -> update", edited.update.length === 1 && edited.update[0].to.amount === 450 && edited.create.length === 0, JSON.stringify(edited));
  const deleted = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Payments: [pay("p1", 500, undefined, "DELETED")] })), existing, noCis);
  check("payment deleted in Xero -> soft delete", deleted.remove.length === 1 && deleted.remove[0] === "row-0", JSON.stringify(deleted));
  const back = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ AmountDue: 700, Payments: [pay("p1", 500)] })), [{ ...existing[0], deletedAt: new Date() }], noCis);
  check("payment reappears -> undelete via update", back.update.length === 1 && back.create.length === 0, JSON.stringify(back));
  const alreadyGone = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({})), [{ ...existing[0], deletedAt: new Date() }], noCis);
  check("already soft-deleted row isn't removed twice", alreadyGone.remove.length === 0, JSON.stringify(alreadyGone));
}
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "PAID", AmountDue: 0, Payments: [pay("p1", 1150)], CreditNotes: [{ CreditNoteID: "c1", AppliedAmount: 50 }] })), [], noCis);
  check("non-CIS: credit note counts as money, settled, no flag", plan.create.length === 2 && plan.flag === null && plan.desired.find((d) => d.xeroPaymentId === "cn:c1").amount === 50, JSON.stringify(plan));
}
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "PAID", AmountDue: 0, Payments: [pay("p1", 1100)] })), [], noCis);
  check("non-CIS: paid in Xero but short -> flagged", plan.flag && plan.flag.startsWith("Check CIS / short payment"), plan.flag);
}

// --- CIS --------------------------------------------------------------------
// Labour 1000 @ 20% CIS = 200 expected deduction; total 1200 (incl. VAT 200).
const cis = { cisApplies: true, cisDeductionExpected: 200 };
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "PAID", AmountDue: 0, Payments: [pay("p1", 1000, "2026-11-18T00:00:00Z")] })), [], cis);
  const row = plan.desired.find((d) => d.xeroPaymentId === "cis:inv-1");
  check("CIS: settled short by exactly the deduction -> cis row", row && row.amount === 0 && row.cisDeducted === 200 && plan.flag === null, JSON.stringify(plan));
  check("CIS: cis row dated with the last payment", row && row.paidOn.toISOString().startsWith("2026-11-18"), row && row.paidOn.toISOString());
  const again = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "PAID", AmountDue: 0, Payments: [pay("p1", 1000, "2026-11-18T00:00:00Z")] })), asExisting(plan), cis);
  check("CIS: re-run idempotent", again.create.length === 0 && again.update.length === 0 && again.remove.length === 0, JSON.stringify(again));
}
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "PAID", AmountDue: 0, Payments: [pay("p1", 1000.6)] })), [], cis);
  const row = plan.desired.find((d) => d.xeroPaymentId === "cis:inv-1");
  check("CIS: within GBP 1 (199.40) -> recorded", row && row.cisDeducted === 199.4 && plan.flag === null, JSON.stringify(plan));
}
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "PAID", AmountDue: 0, Payments: [pay("p1", 990)] })), [], cis);
  check("CIS: shortfall 210 (> GBP 1 off) -> flag, no cis row", plan.flag && plan.flag.includes("expected CIS deduction £200.00") && !plan.desired.some((d) => d.xeroPaymentId.startsWith("cis:")), JSON.stringify(plan));
}
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "PAID", AmountDue: 0, Payments: [pay("p1", 1000)], CreditNotes: [{ CreditNoteID: "c9", CreditNoteNumber: "CN-9", AppliedAmount: 200 }] })), [], cis);
  const cn = plan.desired.find((d) => d.xeroPaymentId === "cn:c9");
  check("CIS: credit note for the deduction -> cisDeducted, not cash", cn && cn.amount === 0 && cn.cisDeducted === 200 && plan.flag === null && !plan.desired.some((d) => d.xeroPaymentId.startsWith("cis:")), JSON.stringify(plan));
}
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "AUTHORISED", AmountDue: 200, Payments: [pay("p1", 1000)] })), [], cis);
  check("CIS: not settled, 200 still due -> flag (record CIS in Xero)", plan.flag && plan.flag.includes("still shows £200.00 due"), plan.flag);
}
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "PAID", AmountDue: 0, Payments: [pay("p1", 1200)] })), [], cis);
  check("CIS: paid in full (no deduction taken) -> no cis row, no flag", plan.flag === null && plan.desired.length === 1, JSON.stringify(plan));
}
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ Status: "VOIDED", AmountDue: 0, Payments: [] })), [], cis);
  check("voided in Xero -> no flag", plan.flag === null, plan.flag);
}

// --- manual alongside ------------------------------------------------------
{
  const plan = reconcileXeroPayments(parseXeroInvoiceSnapshot(inv({ AmountDue: 700, Payments: [pay("p1", 500)] })), [], noCis, 500);
  check("hand-recorded CRM payment alongside Xero payments -> flag", plan.flag && plan.flag.includes("recorded by hand"), plan.flag);
}

if (failed) {
  console.log("\nSome checks FAILED.");
  process.exit(1);
}
console.log("\nAll payment-reconcile checks passed.");
