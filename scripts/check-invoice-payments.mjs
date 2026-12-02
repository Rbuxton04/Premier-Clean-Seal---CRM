// Standalone proof of deriveInvoiceStatus (Phase 2A, section 1) -- the one
// function that decides an invoice's PaymentStatus and paidAt from its
// payments. Pure, no DB/Next imports, so it's safe to run with bare node.
// Covers the brief's own required cases: full, part, overpayment (flagged,
// never blocked), undo (a soft-deleted payment stops counting), and a
// CIS-settled payment (amount + cisDeducted together clear the balance).
// Run with: node scripts/check-invoice-payments.mjs
import { deriveInvoiceStatus } from "../src/lib/invoice-payment-math.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}
function close(a, b, tol = 0.01) {
  return Math.abs(a - b) <= tol;
}
function pay(amount, paidOn, extra = {}) {
  return { amount, cisDeducted: 0, paidOn: new Date(paidOn), deletedAt: null, ...extra };
}

// --- No payments at all -------------------------------------------------
{
  const r = deriveInvoiceStatus(500, []);
  check("no payments: UNPAID", r.status === "UNPAID", r.status);
  check("no payments: paidAt is null", r.paidAt === null, r.paidAt);
  check("no payments: balance equals the total", close(r.balance, 500), r.balance);
}

// --- Full payment in one go ----------------------------------------------
{
  const r = deriveInvoiceStatus(500, [pay(500, "2026-03-10")]);
  check("full payment: PAID", r.status === "PAID", r.status);
  check("full payment: paidAt is that payment's paidOn", r.paidAt?.toISOString().slice(0, 10) === "2026-03-10", r.paidAt);
  check("full payment: balance is 0", close(r.balance, 0), r.balance);
  check("full payment: not flagged overpaid", r.overpaid === false, r.overpaid);
}

// --- Part payment ---------------------------------------------------------
{
  const r = deriveInvoiceStatus(500, [pay(200, "2026-03-10")]);
  check("part payment: PARTIALLY_PAID", r.status === "PARTIALLY_PAID", r.status);
  check("part payment: paidAt stays null until settled", r.paidAt === null, r.paidAt);
  check("part payment: balance is 300", close(r.balance, 300), r.balance);
}

// --- Two part payments that together complete it, in date order ----------
{
  const r = deriveInvoiceStatus(500, [pay(200, "2026-03-10"), pay(300, "2026-03-20")]);
  check("two parts completing: PAID", r.status === "PAID", r.status);
  check("two parts completing: paidAt is the SECOND payment's date (the one that tipped it over)", r.paidAt?.toISOString().slice(0, 10) === "2026-03-20", r.paidAt);
}

// --- Overpayment: flagged, never blocked ----------------------------------
{
  const r = deriveInvoiceStatus(500, [pay(600, "2026-03-10")]);
  check("overpayment: still resolves to PAID (never blocked)", r.status === "PAID", r.status);
  check("overpayment: overpaid flag is true", r.overpaid === true, r.overpaid);
  check("overpayment: balance is negative (-100)", close(r.balance, -100), r.balance);
  check("overpayment: paidAt is still set", r.paidAt !== null, r.paidAt);
}

// --- Undo: a soft-deleted payment stops counting --------------------------
{
  const payments = [pay(500, "2026-03-10"), pay(200, "2026-03-15", { deletedAt: new Date("2026-03-16") })];
  const r = deriveInvoiceStatus(500, payments);
  check("undo: the deleted payment is excluded from settled", close(r.settled, 500), r.settled);
  check("undo: status is unaffected by a deleted payment that was never needed", r.status === "PAID", r.status);
}
{
  // The deleted payment was the one that had completed it -- undoing it
  // must drop the invoice back out of PAID, and clear paidAt.
  const payments = [pay(300, "2026-03-10"), pay(200, "2026-03-15", { deletedAt: new Date("2026-03-16") })];
  const r = deriveInvoiceStatus(500, payments);
  check("undo: dropping the completing payment clears PAID", r.status === "PARTIALLY_PAID", r.status);
  check("undo: paidAt is cleared (null)", r.paidAt === null, r.paidAt);
  check("undo: balance reverts to reflect only the remaining payment", close(r.balance, 200), r.balance);
}

// --- CIS-settled: amount + cisDeducted together clear the balance --------
{
  // A CIS contractor pays 80% of labour cash and withholds 20% as CIS --
  // both halves count toward "settled".
  const r = deriveInvoiceStatus(500, [{ amount: 400, cisDeducted: 100, paidOn: new Date("2026-03-10"), deletedAt: null }]);
  check("CIS-settled: PAID (amount + cisDeducted together reach the total)", r.status === "PAID", r.status);
  check("CIS-settled: settled is 500 (400 + 100)", close(r.settled, 500), r.settled);
  check("CIS-settled: balance is 0", close(r.balance, 0), r.balance);
}
{
  // Only the cash arrived so far -- the CIS portion isn't recorded yet.
  const r = deriveInvoiceStatus(500, [{ amount: 400, cisDeducted: 0, paidOn: new Date("2026-03-10"), deletedAt: null }]);
  check("CIS pending: PARTIALLY_PAID until the CIS portion is recorded too", r.status === "PARTIALLY_PAID", r.status);
  check("CIS pending: balance is 100 (the unrecorded CIS portion)", close(r.balance, 100), r.balance);
}

console.log(failed ? "\nFAILED" : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
