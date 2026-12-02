// Phase 2A, section 1 -- the one function that decides an invoice's
// PaymentStatus and paidAt. No DB, no imports: both invoice.service.ts's
// recomputeInvoiceStatus (the only writer of these two fields after an
// invoice is created) and scripts/check-invoice-payments.mjs call this
// directly, so the real behaviour and the test are provably the same
// code.

export type PaymentForStatus = {
  amount: number;
  cisDeducted: number;
  paidOn: Date;
  deletedAt: Date | null;
};

export type DerivedInvoiceStatus = {
  status: "UNPAID" | "PARTIALLY_PAID" | "PAID";
  /** The paidOn of whichever payment's cumulative total first reached the invoice total, in paidOn order -- null unless status is PAID. */
  paidAt: Date | null;
  /** Sum of amount + cisDeducted across every non-deleted payment. */
  settled: number;
  /** total - settled. Negative means overpaid -- never clamped here, since that's exactly the signal the UI flags; see overpaid below for a plain boolean. */
  balance: number;
  overpaid: boolean;
};

/** Floating-point-safe "is A at least B", a penny apart counts as equal. */
function atLeast(a: number, b: number): boolean {
  return a >= b - 0.005;
}

export function deriveInvoiceStatus(total: number, payments: PaymentForStatus[]): DerivedInvoiceStatus {
  const active = payments.filter((p) => !p.deletedAt);
  const settled = +active.reduce((sum, p) => sum + p.amount + p.cisDeducted, 0).toFixed(2);
  const balance = +(total - settled).toFixed(2);
  const overpaid = settled > total + 0.005;

  if (settled <= 0 || !atLeast(settled, 0.01)) {
    return { status: "UNPAID", paidAt: null, settled, balance, overpaid: false };
  }

  if (atLeast(settled, total)) {
    // paidAt = the paidOn of whichever payment's running total first
    // reached the invoice total, oldest paidOn first (ties broken by
    // createdAt -- not part of this type, so same-day payments keep
    // whatever order the caller already sorted them in).
    let running = 0;
    let completedAt: Date | null = null;
    for (const p of [...active].sort((a, b) => a.paidOn.getTime() - b.paidOn.getTime())) {
      running += p.amount + p.cisDeducted;
      if (atLeast(running, total)) {
        completedAt = p.paidOn;
        break;
      }
    }
    return { status: "PAID", paidAt: completedAt, settled, balance, overpaid };
  }

  return { status: "PARTIALLY_PAID", paidAt: null, settled, balance, overpaid: false };
}
