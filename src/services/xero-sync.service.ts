import { Prisma, type XeroSyncTrigger } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { formatGBP } from "@/lib/utils";
import { parseXeroInvoiceSnapshot, reconcileXeroPayments, type ReconcilePlan, type ExistingXeroPayment } from "@/lib/xero/payment-reconcile";
import { xeroRequest, describeXeroError } from "@/services/xero-api.service";
import {
  getActiveXeroConnection, isXeroLinked, markXeroSynced, recordXeroConnectionError,
  type ActiveXeroConnection,
} from "@/services/xero-connection.service";
import { recomputeInvoiceStatus } from "@/services/invoice.service";

// Phase 2B, section 5 -- payments coming back from Xero. Once an invoice is
// linked, Xero is the source of truth for its payments: the sync reads each
// linked invoice (Payments, CreditNotes, Overpayments, Prepayments come
// embedded in GET /Invoices) and reconciles them into InvoicePayment rows
// with source XERO via the pure reconcileXeroPayments, then lets the
// existing recomputeInvoiceStatus derive the status exactly as it does for
// a hand-recorded payment. Nothing here changes invoice maths.
//
// Runs: the daily cron (before invoice-chasers, so chasers see today's
// payments), "Sync now" on the settings card (full) and on an invoice
// (that invoice), and a light, debounced single-invoice sync when an
// invoice page is opened.

const BATCH = 50; // IDs per GET /Invoices call -- well inside one 100-row page
const OVERLAP_MS = 10 * 60 * 1000; // re-read the last 10 minutes so clock skew can't lose an edit
const LIGHT_SYNC_DEBOUNCE_MS = 5 * 60 * 1000;
const LIGHT_SYNC_TIMEOUT_MS = 5000;
/** A sync older than this counts as failing (cron runs daily). */
const STALE_AFTER_MS = 26 * 60 * 60 * 1000;

type XeroInvoiceRaw = Record<string, unknown>;
type InvoicesResponse = { Invoices?: XeroInvoiceRaw[] };

export type XeroSyncSummary = {
  ok: boolean;
  skipped: string | null;
  invoicesChecked: number;
  paymentsAdded: number;
  paymentsRemoved: number;
  invoicesFlagged: number;
  error: string | null;
};

type InvoiceApplyResult = { added: number; removed: number; changed: boolean; flagged: boolean };

const linkedSelect = {
  id: true, invoiceNumber: true, customerId: true, jobId: true, xeroInvoiceId: true, xeroStatus: true, xeroPaymentFlag: true,
  cisApplies: true, cisDeductionExpected: true,
} satisfies Prisma.InvoiceSelect;
type LinkedInvoice = Prisma.InvoiceGetPayload<{ select: typeof linkedSelect }>;

const emptySummary = (over: Partial<XeroSyncSummary>): XeroSyncSummary => ({
  ok: true, skipped: null, invoicesChecked: 0, paymentsAdded: 0, paymentsRemoved: 0, invoicesFlagged: 0, error: null, ...over,
});

/** Applies one Xero invoice snapshot to its CRM invoice. Idempotent. */
async function applyXeroInvoice(inv: LinkedInvoice, raw: XeroInvoiceRaw): Promise<InvoiceApplyResult> {
  const snapshot = parseXeroInvoiceSnapshot(raw);
  const payments = await db.invoicePayment.findMany({
    where: { invoiceId: inv.id },
    select: { id: true, source: true, xeroPaymentId: true, amount: true, cisDeducted: true, paidOn: true, deletedAt: true },
  });
  const existing: ExistingXeroPayment[] = payments
    .filter((p) => p.source === "XERO" && p.xeroPaymentId)
    .map((p) => ({ id: p.id, xeroPaymentId: p.xeroPaymentId as string, amount: Number(p.amount), cisDeducted: Number(p.cisDeducted), paidOn: p.paidOn, deletedAt: p.deletedAt }));
  const manualSettled = payments
    .filter((p) => p.source === "MANUAL" && !p.deletedAt)
    .reduce((s, p) => s + Number(p.amount) + Number(p.cisDeducted), 0);

  const plan: ReconcilePlan = reconcileXeroPayments(
    snapshot,
    existing,
    { cisApplies: inv.cisApplies, cisDeductionExpected: inv.cisDeductionExpected == null ? null : Number(inv.cisDeductionExpected) },
    manualSettled
  );

  const now = new Date();
  for (const d of [...plan.create, ...plan.update.map((u) => u.to)]) {
    const data = { amount: d.amount, cisDeducted: d.cisDeducted, paidOn: d.paidOn, reference: d.reference, method: d.method, deletedAt: null };
    try {
      await db.invoicePayment.upsert({
        where: { xeroPaymentId: d.xeroPaymentId },
        create: { invoiceId: inv.id, source: "XERO", xeroPaymentId: d.xeroPaymentId, ...data },
        update: data,
      });
    } catch (err) {
      // Two syncs racing to create the same row: the other one won, which is the same result.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    }
  }
  if (plan.remove.length) {
    await db.invoicePayment.updateMany({ where: { id: { in: plan.remove }, deletedAt: null }, data: { deletedAt: now } });
  }

  const gone = snapshot.status === "VOIDED" || snapshot.status === "DELETED";
  await db.invoice.update({
    where: { id: inv.id },
    data: {
      xeroStatus: snapshot.status || inv.xeroStatus,
      xeroSyncedAt: now,
      xeroPaymentFlag: gone ? `${snapshot.status === "VOIDED" ? "Voided" : "Deleted"} in Xero -- void it in the CRM too, or unlink it if it was replaced.` : plan.flag,
    },
  });

  const changed = plan.create.length > 0 || plan.update.length > 0 || plan.remove.length > 0;
  if (changed) {
    await recomputeInvoiceStatus(inv.id);
    const events: string[] = [
      ...plan.create.map((d) => (d.amount > 0 ? `Payment of ${formatGBP(d.amount)} received (from Xero) on ${inv.invoiceNumber}` : `CIS deduction of ${formatGBP(d.cisDeducted)} recorded (from Xero) on ${inv.invoiceNumber}`)),
      ...(plan.update.length ? [`${plan.update.length} payment${plan.update.length === 1 ? "" : "s"} on ${inv.invoiceNumber} updated from Xero`] : []),
      ...(plan.remove.length ? [`${plan.remove.length} payment${plan.remove.length === 1 ? "" : "s"} on ${inv.invoiceNumber} removed (deleted in Xero)`] : []),
    ];
    for (const title of events) {
      await db.timelineEvent.create({ data: { customerId: inv.customerId, jobId: inv.jobId, invoiceId: inv.id, type: "INVOICE_XERO", title } });
    }
  }
  return { added: plan.create.length, removed: plan.remove.length, changed, flagged: Boolean(plan.flag) || gone };
}

async function fetchBatch(ids: string[], connection: ActiveXeroConnection, since: Date | undefined): Promise<XeroInvoiceRaw[]> {
  const res = await xeroRequest<InvoicesResponse>("/Invoices", {
    query: { IDs: ids.join(","), page: 1 },
    ifModifiedSince: since,
    connection,
  });
  return res.Invoices ?? [];
}

async function loadLinkedInvoices(onlyId?: string): Promise<LinkedInvoice[]> {
  return db.invoice.findMany({
    where: { ...(onlyId ? { id: onlyId } : {}), deletedAt: null, xeroInvoiceId: { not: null }, customer: { organisationId: ORG_ID } },
    select: linkedSelect,
    orderBy: { createdAt: "asc" },
  });
}

/** Full sync of every linked invoice, incremental via If-Modified-Since. Writes one XeroSyncLog row (unless Xero isn't set up). */
export async function runXeroSync(trigger: XeroSyncTrigger): Promise<XeroSyncSummary> {
  if (!(await isXeroLinked())) return emptySummary({ skipped: "not connected" });

  const startedAt = new Date();
  const log = await db.xeroSyncLog.create({ data: { organisationId: ORG_ID, trigger, startedAt } });
  const finish = async (s: XeroSyncSummary): Promise<XeroSyncSummary> => {
    await db.xeroSyncLog.update({
      where: { id: log.id },
      data: { finishedAt: new Date(), ok: s.ok, invoicesChecked: s.invoicesChecked, paymentsAdded: s.paymentsAdded, paymentsRemoved: s.paymentsRemoved, invoicesFlagged: s.invoicesFlagged, error: s.error },
    });
    return s;
  };

  const connection = await getActiveXeroConnection();
  if (!connection) return finish(emptySummary({ ok: false, error: "Xero needs reconnecting -- open Settings > Integrations and press Reconnect." }));

  const summary = emptySummary({});
  try {
    const linked = await loadLinkedInvoices();
    const byXeroId = new Map(linked.map((i) => [i.xeroInvoiceId as string, i]));
    const since = connection.lastSyncAt ? new Date(connection.lastSyncAt.getTime() - OVERLAP_MS) : undefined;
    const ids = Array.from(byXeroId.keys());
    for (let i = 0; i < ids.length; i += BATCH) {
      const rows = await fetchBatch(ids.slice(i, i + BATCH), connection, since);
      for (const raw of rows) {
        const inv = byXeroId.get(typeof raw.InvoiceID === "string" ? raw.InvoiceID : "");
        if (!inv) continue;
        const r = await applyXeroInvoice(inv, raw);
        summary.invoicesChecked++;
        summary.paymentsAdded += r.added;
        summary.paymentsRemoved += r.removed;
        if (r.flagged) summary.invoicesFlagged++;
      }
    }
    await markXeroSynced(connection.id, startedAt);
    return finish(summary);
  } catch (err) {
    const message = describeXeroError(err);
    await recordXeroConnectionError(connection.id, `Sync failed: ${message}`).catch(() => undefined);
    return finish({ ...summary, ok: false, error: message });
  }
}

export type SingleSyncResult = { ok: true; added: number; removed: number; flagged: boolean } | { ok: false; message: string };

/** "Sync now" on one invoice: re-reads it from Xero in full (no If-Modified-Since). */
export async function syncInvoiceFromXero(invoiceId: string): Promise<SingleSyncResult> {
  const [inv] = await loadLinkedInvoices(invoiceId);
  if (!inv) return { ok: false, message: "This invoice isn't linked to Xero." };
  const connection = await getActiveXeroConnection();
  if (!connection) return { ok: false, message: "Xero needs reconnecting -- open Settings > Integrations and press Reconnect." };
  try {
    const res = await xeroRequest<InvoicesResponse>(`/Invoices/${encodeURIComponent(inv.xeroInvoiceId as string)}`, { connection });
    const raw = res.Invoices?.[0];
    if (!raw) return { ok: false, message: "Xero didn't return this invoice -- it may have been deleted there." };
    const r = await applyXeroInvoice(inv, raw);
    return { ok: true, added: r.added, removed: r.removed, flagged: r.flagged };
  } catch (err) {
    return { ok: false, message: describeXeroError(err) };
  }
}

/**
 * Light sync when an invoice page is opened: only if linked, only if the
 * last sync of this invoice is over 5 minutes old, and never makes the page
 * wait more than ~5s or fail -- a slow or failing Xero just means the page
 * shows what was last synced.
 */
export async function lightSyncInvoiceIfStale(invoiceId: string): Promise<void> {
  try {
    const inv = await db.invoice.findUnique({ where: { id: invoiceId }, select: { xeroInvoiceId: true, xeroSyncedAt: true, deletedAt: true } });
    if (!inv?.xeroInvoiceId || inv.deletedAt) return;
    if (inv.xeroSyncedAt && Date.now() - inv.xeroSyncedAt.getTime() < LIGHT_SYNC_DEBOUNCE_MS) return;
    if (!(await isXeroLinked())) return;
    // Claim the slot first so several tabs opening at once don't all call Xero.
    const claimed = await db.invoice.updateMany({
      where: { id: invoiceId, OR: [{ xeroSyncedAt: null }, { xeroSyncedAt: { lt: new Date(Date.now() - LIGHT_SYNC_DEBOUNCE_MS) } }] },
      data: { xeroSyncedAt: new Date() },
    });
    if (claimed.count === 0) return;
    await Promise.race([
      syncInvoiceFromXero(invoiceId),
      new Promise((resolve) => setTimeout(resolve, LIGHT_SYNC_TIMEOUT_MS)),
    ]);
  } catch (err) {
    console.warn("[xero] light sync failed", describeXeroError(err));
  }
}

export type XeroSyncHealth = {
  linked: boolean;
  /** True when the last sync failed, Xero needs reconnecting, or no successful sync in over a day. Chasers skip linked invoices while this is true. */
  failing: boolean;
  lastOkAt: Date | null;
  lastError: string | null;
  flaggedCount: number;
};

export async function getXeroSyncHealth(): Promise<XeroSyncHealth> {
  if (!(await isXeroLinked())) return { linked: false, failing: false, lastOkAt: null, lastError: null, flaggedCount: 0 };
  const [connection, lastLog, linkedCount, flaggedCount] = await Promise.all([
    db.xeroConnection.findFirst({ where: { organisationId: ORG_ID, disconnectedAt: null }, orderBy: { createdAt: "desc" }, select: { lastSyncAt: true, needsReconnect: true, refreshTokenEnc: true } }),
    db.xeroSyncLog.findFirst({ where: { organisationId: ORG_ID, finishedAt: { not: null } }, orderBy: { startedAt: "desc" }, select: { ok: true, error: true } }),
    db.invoice.count({ where: { deletedAt: null, xeroInvoiceId: { not: null }, customer: { organisationId: ORG_ID } } }),
    db.invoice.count({ where: { deletedAt: null, xeroPaymentFlag: { not: null }, customer: { organisationId: ORG_ID } } }),
  ]);
  const lastOkAt = connection?.lastSyncAt ?? null;
  const reconnect = Boolean(connection?.needsReconnect || !connection?.refreshTokenEnc);
  const stale = linkedCount > 0 && (!lastOkAt || Date.now() - lastOkAt.getTime() > STALE_AFTER_MS);
  const failing = reconnect || lastLog?.ok === false || stale;
  const lastError = reconnect
    ? "Xero needs reconnecting."
    : lastLog?.ok === false
      ? lastLog.error ?? "The last Xero sync failed."
      : stale
        ? "No successful Xero sync in the last day."
        : null;
  return { linked: true, failing, lastOkAt, lastError, flaggedCount };
}

export type XeroSyncLogRow = {
  id: string; trigger: XeroSyncTrigger; startedAt: Date; finishedAt: Date | null; ok: boolean;
  invoicesChecked: number; paymentsAdded: number; paymentsRemoved: number; invoicesFlagged: number; error: string | null;
};

export async function listRecentXeroSyncs(limit = 20): Promise<XeroSyncLogRow[]> {
  return db.xeroSyncLog.findMany({
    where: { organisationId: ORG_ID },
    orderBy: { startedAt: "desc" },
    take: limit,
    select: { id: true, trigger: true, startedAt: true, finishedAt: true, ok: true, invoicesChecked: true, paymentsAdded: true, paymentsRemoved: true, invoicesFlagged: true, error: true },
  });
}

export const PAYMENTS_FROM_XERO_MESSAGE =
  "Payments for this invoice come from Xero -- record the payment in Xero, then press Sync now.";

/** True when a linked invoice's payments must come from Xero (so hand-recording is refused). False once Xero is disconnected -- the app is then back to Phase 2A behaviour. */
export async function paymentsComeFromXero(invoiceId: string): Promise<boolean> {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, select: { xeroInvoiceId: true } });
  if (!inv?.xeroInvoiceId) return false;
  return isXeroLinked();
}

/** True for a payment row the Xero sync owns (it can't be undone by hand while Xero is connected -- delete it in Xero instead). */
export async function isXeroOwnedPayment(paymentId: string): Promise<boolean> {
  const p = await db.invoicePayment.findUnique({ where: { id: paymentId }, select: { source: true } });
  if (p?.source !== "XERO") return false;
  return isXeroLinked();
}

/** Of these invoice ids, the ones whose payments come from Xero (for the bulk "Mark paid" guard). */
export async function filterXeroPaymentInvoices(invoiceIds: string[]): Promise<Set<string>> {
  if (invoiceIds.length === 0 || !(await isXeroLinked())) return new Set();
  const rows = await db.invoice.findMany({ where: { id: { in: invoiceIds }, xeroInvoiceId: { not: null } }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}
