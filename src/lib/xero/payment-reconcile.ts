// Phase 2B, section 5 -- turning a Xero invoice's payments and credits into
// the CRM's InvoicePayment rows (source XERO). Once an invoice is linked,
// Xero is the source of truth for its payments (bank reconciliation
// happens there). Pure -- no DB, no fetch, no imports -- so
// scripts/check-xero-payment-reconcile.mjs proves it against fixtures in
// Xero's own JSON shape.
//
// Every Xero record maps to exactly one CRM row, keyed by xeroPaymentId:
//   Payments[]       -> "<PaymentID>"           amount = Amount
//   CreditNotes[]    -> "cn:<CreditNoteID>"     amount = AppliedAmount
//   Overpayments[]   -> "op:<OverpaymentID>"    amount = AppliedAmount
//   Prepayments[]    -> "pp:<PrepaymentID>"     amount = AppliedAmount
//   CIS shortfall    -> "cis:<InvoiceID>"       amount 0, cisDeducted = shortfall
// so re-running the sync is idempotent: rows are created once, updated if
// Xero's figure changed, and soft-deleted when the record disappears from
// Xero (a payment deleted there) -- never double counted.
//
// CIS (section 5.3): if a CIS invoice is fully settled in Xero but less
// cash (+ credits) came in than its total, the difference is recorded as
// cisDeducted when it matches the expected deduction within GBP 1;
// otherwise the invoice is flagged "Check CIS / short payment". A credit
// note applied for (within GBP 1 of) the expected deduction is treated as
// the CIS deduction rather than as money received, since that's the
// usual way it's entered in Xero.

export type XeroPaymentLine = { xeroPaymentId: string; date: Date; amount: number; reference: string | null; kind: "payment" | "credit-note" | "overpayment" | "prepayment" };

export type XeroInvoiceSnapshot = {
  invoiceId: string;
  status: string;
  total: number;
  amountDue: number;
  updatedAt: Date | null;
  lines: XeroPaymentLine[];
};

export type ExistingXeroPayment = {
  id: string;
  xeroPaymentId: string;
  amount: number;
  cisDeducted: number;
  paidOn: Date;
  deletedAt: Date | null;
};

export type CisContext = { cisApplies: boolean; cisDeductionExpected: number | null };

export type DesiredPayment = {
  xeroPaymentId: string;
  amount: number;
  cisDeducted: number;
  paidOn: Date;
  reference: string | null;
  method: "BANK_TRANSFER" | "OTHER";
};

export type ReconcilePlan = {
  desired: DesiredPayment[];
  create: DesiredPayment[];
  /** Existing rows whose figure/date changed, or that were soft-deleted and are back in Xero. */
  update: Array<{ id: string; to: DesiredPayment }>;
  /** Existing active rows Xero no longer has -- soft delete. */
  remove: string[];
  /** Plain-English reason the owner should look, or null. */
  flag: string | null;
};

const CIS_TOLERANCE = 1; // GBP, per the brief
const r2 = (n: number) => Math.round(n * 100) / 100;
const gbp = (n: number) => `£${n.toFixed(2)}`;

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string" || value === "") return null;
  const ms = /\/Date\((-?\d+)([+-]\d{4})?\)\//.exec(value);
  if (ms) return new Date(Number(ms[1]));
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Normalises one invoice object from GET /Invoices into what reconciliation needs. Deleted payments are dropped (and so get soft-deleted here). */
export function parseXeroInvoiceSnapshot(raw: Record<string, unknown>): XeroInvoiceSnapshot {
  const lines: XeroPaymentLine[] = [];
  const arr = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as Array<Record<string, unknown>>) : []);

  for (const p of arr("Payments")) {
    if (str(p.Status) === "DELETED") continue;
    const id = str(p.PaymentID);
    if (!id) continue;
    lines.push({ xeroPaymentId: id, date: parseDate(p.Date) ?? new Date(0), amount: r2(num(p.Amount)), reference: str(p.Reference) || null, kind: "payment" });
  }
  for (const c of arr("CreditNotes")) {
    const id = str(c.CreditNoteID);
    if (!id) continue;
    const applied = r2(num(c.AppliedAmount ?? c.Total));
    if (applied <= 0) continue;
    lines.push({ xeroPaymentId: `cn:${id}`, date: parseDate(c.Date) ?? new Date(0), amount: applied, reference: str(c.CreditNoteNumber) ? `Credit note ${str(c.CreditNoteNumber)}` : "Credit note", kind: "credit-note" });
  }
  for (const o of arr("Overpayments")) {
    const id = str(o.OverpaymentID);
    if (!id) continue;
    const applied = r2(num(o.AppliedAmount));
    if (applied <= 0) continue;
    lines.push({ xeroPaymentId: `op:${id}`, date: parseDate(o.Date) ?? new Date(0), amount: applied, reference: "Overpayment applied", kind: "overpayment" });
  }
  for (const p of arr("Prepayments")) {
    const id = str(p.PrepaymentID);
    if (!id) continue;
    const applied = r2(num(p.AppliedAmount));
    if (applied <= 0) continue;
    lines.push({ xeroPaymentId: `pp:${id}`, date: parseDate(p.Date) ?? new Date(0), amount: applied, reference: "Prepayment applied", kind: "prepayment" });
  }

  return {
    invoiceId: str(raw.InvoiceID),
    status: str(raw.Status),
    total: r2(num(raw.Total)),
    amountDue: r2(num(raw.AmountDue)),
    updatedAt: parseDate(raw.UpdatedDateUTC),
    lines,
  };
}

function sameDay(a: Date, b: Date): boolean {
  return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
}

export function reconcileXeroPayments(
  snapshot: XeroInvoiceSnapshot,
  existing: ExistingXeroPayment[],
  cis: CisContext,
  /** Sum of active MANUAL payments on the same invoice -- money typed in before it was linked. */
  manualSettled = 0
): ReconcilePlan {
  const expected = cis.cisApplies && cis.cisDeductionExpected != null ? r2(cis.cisDeductionExpected) : null;
  const desired: DesiredPayment[] = [];
  let cisRecorded = false;

  for (const l of snapshot.lines) {
    const isCisCredit = l.kind === "credit-note" && expected != null && expected > 0 && !cisRecorded && Math.abs(l.amount - expected) <= CIS_TOLERANCE;
    if (isCisCredit) {
      cisRecorded = true;
      desired.push({ xeroPaymentId: l.xeroPaymentId, amount: 0, cisDeducted: l.amount, paidOn: l.date, reference: `${l.reference ?? "Credit note"} (CIS deduction)`, method: "OTHER" });
    } else {
      desired.push({ xeroPaymentId: l.xeroPaymentId, amount: l.amount, cisDeducted: 0, paidOn: l.date, reference: l.reference, method: l.kind === "payment" ? "BANK_TRANSFER" : "OTHER" });
    }
  }

  const received = r2(desired.reduce((s, d) => s + d.amount + d.cisDeducted, 0));
  const shortfall = r2(snapshot.total - received);
  const settledInXero = snapshot.status === "PAID" || (snapshot.status === "AUTHORISED" && snapshot.amountDue <= 0.005);
  const gone = snapshot.status === "VOIDED" || snapshot.status === "DELETED";
  let flag: string | null = null;

  if (!gone && settledInXero && shortfall > 0.005) {
    if (expected != null && expected > 0 && !cisRecorded && Math.abs(shortfall - expected) <= CIS_TOLERANCE) {
      const lastPayment = desired.filter((d) => d.amount > 0).sort((a, b) => b.paidOn.getTime() - a.paidOn.getTime())[0];
      desired.push({
        xeroPaymentId: `cis:${snapshot.invoiceId}`,
        amount: 0,
        cisDeducted: shortfall,
        paidOn: lastPayment?.paidOn ?? snapshot.updatedAt ?? new Date(),
        reference: "CIS deducted by contractor (from Xero settlement)",
        method: "OTHER",
      });
      cisRecorded = true;
    } else {
      flag = `Check CIS / short payment: settled in Xero, but ${gbp(shortfall)} less than the ${gbp(snapshot.total)} total was received${expected != null ? ` (expected CIS deduction ${gbp(expected)})` : ""}.`;
    }
  } else if (!gone && !settledInXero && expected != null && expected > 0 && !cisRecorded && received > 0 && Math.abs(snapshot.amountDue - expected) <= CIS_TOLERANCE) {
    flag = `Check CIS / short payment: Xero still shows ${gbp(snapshot.amountDue)} due -- about the expected CIS deduction (${gbp(expected)}). If the contractor deducted CIS, record it in Xero so the invoice is settled.`;
  }

  if (!flag && manualSettled > 0.005 && desired.length > 0) {
    flag = `This invoice has ${gbp(manualSettled)} recorded by hand in the CRM as well as payments from Xero -- if it's the same money, undo the hand-recorded payment.`;
  }

  // Diff against what's already stored.
  const byId = new Map(existing.map((e) => [e.xeroPaymentId, e]));
  const create: DesiredPayment[] = [];
  const update: Array<{ id: string; to: DesiredPayment }> = [];
  for (const d of desired) {
    const e = byId.get(d.xeroPaymentId);
    if (!e) create.push(d);
    else if (e.deletedAt || Math.abs(e.amount - d.amount) > 0.004 || Math.abs(e.cisDeducted - d.cisDeducted) > 0.004 || !sameDay(e.paidOn, d.paidOn)) {
      update.push({ id: e.id, to: d });
    }
  }
  const wanted = new Set(desired.map((d) => d.xeroPaymentId));
  const remove = existing.filter((e) => !e.deletedAt && !wanted.has(e.xeroPaymentId)).map((e) => e.id);

  return { desired, create, update, remove, flag };
}
