import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileDown, Trash2 } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SectorBadge } from "@/components/sector-badge";
import { Timeline } from "@/app/(crm)/customers/[id]/timeline";
import { RecordActionButton } from "@/components/record-action-button";
import { formatGBP } from "@/lib/utils";
import { getCurrentUser } from "@/lib/auth";
import { hasRole, canViewFinancials } from "@/lib/permissions";
import { getInvoice, getInvoiceTimeline, isInvoiceLineEditLocked } from "@/services/invoice.service";
import { getOrgSettings } from "@/lib/settings";
import { deriveInvoiceStatus } from "@/lib/invoice-payment-math";
import { paymentStatusLabels } from "@/validators/job";
import { deleteInvoiceAction } from "../actions";
import { RecordPaymentForm } from "./record-payment-form";
import { PaymentsTable } from "./payments-table";
import { SendInvoiceButton } from "./send-invoice-button";
import { MarkPaidForm } from "./mark-paid-form";
import { LineItemsEditor } from "./line-items-editor";
import { PoNumberField } from "./po-number-field";
import { ReverseChargeToggle } from "./reverse-charge-toggle";
import { ChaseControls } from "./chase-controls";
import { XeroInvoicePanel } from "./xero-invoice-panel";
import { XeroStatusChip } from "@/components/xero/xero-status-chip";
import { isXeroLinked } from "@/services/xero-connection.service";
import { getInvoiceXeroView, CHANGED_AFTER_APPROVAL_MESSAGE } from "@/services/xero-invoice.service";
import { xeroInvoiceUrl } from "@/lib/xero/config";
import { lightSyncInvoiceIfStale } from "@/services/xero-sync.service";
import { XeroPaymentsNotice } from "./xero-payments-notice";

export const dynamic = "force-dynamic";

const statusBadgeVariant: Record<string, "success" | "warning" | "danger" | "outline"> = {
  PAID: "success",
  PARTIALLY_PAID: "warning",
  DEPOSIT_PAID: "warning",
  OVERDUE: "danger",
  UNPAID: "outline",
  REFUNDED: "outline",
};

export default async function InvoiceDetailPage({ params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!canViewFinancials(user?.roles ?? [])) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Invoice</h1>
        <Badge variant="warning">Invoices are restricted to Admin and Office roles.</Badge>
      </div>
    );
  }

  // Phase 2B, section 5 -- a linked invoice quietly re-reads its payments
  // from Xero first (debounced to once per 5 minutes, never more than ~5s,
  // never fails the page). A no-op when Xero isn't connected.
  await lightSyncInvoiceIfStale(params.id);
  const invoice = await getInvoice(params.id);
  if (!invoice) notFound();
  const isAdmin = hasRole(user, "ADMIN");
  const org = await getOrgSettings().catch(() => null);

  const activePayments = invoice.payments.filter((p) => !p.deletedAt);
  const derived = deriveInvoiceStatus(
    Number(invoice.amount),
    invoice.payments.map((p) => ({ amount: Number(p.amount), cisDeducted: Number(p.cisDeducted), paidOn: p.paidOn, deletedAt: p.deletedAt }))
  );
  const timeline = await getInvoiceTimeline(invoice.id);
  // Phase 2B -- nothing Xero-related renders unless Xero is connected.
  const xeroOn = await isXeroLinked().catch(() => false);
  const xeroView = xeroOn ? await getInvoiceXeroView(invoice.id) : null;
  const paymentsFromXero = Boolean(xeroView?.linked);

  const isOverdue = (invoice.status === "UNPAID" || invoice.status === "PARTIALLY_PAID") && new Date(invoice.dueDate) < new Date();
  const locked = isInvoiceLineEditLocked(invoice, activePayments.length > 0);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/invoices" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to invoices
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight">{invoice.invoiceNumber}</h1>
            <SectorBadge sector={invoice.sector} />
            <Badge variant={isOverdue ? "danger" : statusBadgeVariant[invoice.status] ?? "outline"}>
              {isOverdue ? "Overdue" : paymentStatusLabels[invoice.status as keyof typeof paymentStatusLabels] ?? invoice.status}
            </Badge>
            {derived.overpaid && <Badge variant="warning">Overpaid</Badge>}
            {xeroView && <XeroStatusChip xeroInvoiceId={xeroView.xeroInvoiceId} xeroStatus={xeroView.xeroStatus} xeroSyncError={xeroView.xeroSyncError} xeroPaymentFlag={invoice.xeroPaymentFlag} />}
          </div>
          {isAdmin && (
            <RecordActionButton
              label="Void / delete"
              pendingLabel="Voiding…"
              variant="destructive"
              icon={<Trash2 className="h-3.5 w-3.5" />}
              confirmMessage={`Are you sure you want to void/delete invoice ${invoice.invoiceNumber}? It will be hidden but can be restored by an admin.`}
              action={deleteInvoiceAction.bind(null, invoice.id)}
              redirectTo="/invoices"
            />
          )}
        </div>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 text-sm text-muted-foreground">
          <Link href={`/customers/${invoice.customer.id}`} className="text-primary hover:underline">{invoice.customer.name}</Link>
          {invoice.job && (
            <>
              {" — "}
              <Link href={`/jobs/${invoice.job.id}`} className="text-primary hover:underline">{invoice.job.jobNumber}</Link>
            </>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          Issued {new Date(invoice.createdAt).toLocaleDateString("en-GB")} — Due {new Date(invoice.dueDate).toLocaleDateString("en-GB")}
          {invoice.sentAt && ` — Sent ${new Date(invoice.sentAt).toLocaleDateString("en-GB")}`}
        </p>
        <div className="mt-2 flex items-center gap-2">
          <span className="text-xs text-muted-foreground">PO / order number:</span>
          <PoNumberField invoiceId={invoice.id} poNumber={invoice.poNumber} />
        </div>
        {invoice.customer.poRequired && !invoice.poNumber && (
          <Badge variant="warning" className="mt-2">PO required — not received yet</Badge>
        )}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-sm">Lines</CardTitle></CardHeader>
        <CardContent>
          <LineItemsEditor invoiceId={invoice.id} lines={invoice.lineItems} locked={locked} isAdmin={isAdmin} hasJob={Boolean(invoice.job)} />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-sm">Totals</CardTitle></CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatGBP(Number(invoice.subtotal))}</span></div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{invoice.vatApplied ? `VAT (${Number(invoice.vatRatePercent)}%)` : "VAT (not registered)"}</span>
              <span>{formatGBP(Number(invoice.vatAmount))}</span>
            </div>
            <div className="flex justify-between border-t pt-1.5 font-semibold"><span>Amount due</span><span>{formatGBP(Number(invoice.amount))}</span></div>
            {invoice.cisApplies && (
              <div className="mt-2 space-y-1 rounded-md border bg-muted/30 p-2 text-xs">
                <div className="flex justify-between"><span className="text-muted-foreground">Labour</span><span>{formatGBP(Number(invoice.cisLabourTotal))}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Materials</span><span>{formatGBP(Number(invoice.cisMaterialsTotal))}</span></div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {Number(invoice.cisRatePercent) === 0 ? "Gross payment status" : `CIS deduction at ${Number(invoice.cisRatePercent)}% on labour`}
                  </span>
                  <span>{formatGBP(Number(invoice.cisDeductionExpected))}</span>
                </div>
                <div className="flex justify-between font-medium"><span>Amount payable after CIS</span><span>{formatGBP(Number(invoice.amountDueAfterCis))}</span></div>
              </div>
            )}
            <div className="flex justify-between"><span className="text-muted-foreground">Settled</span><span>{formatGBP(derived.settled)}</span></div>
            <div className="flex justify-between font-medium"><span>Balance</span><span>{formatGBP(derived.balance)}</span></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-sm">Actions</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-start gap-3">
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer">
                <FileDown className="h-3.5 w-3.5" /> Download PDF
              </a>
            </Button>
            <SendInvoiceButton
              invoiceId={invoice.id}
              hasBeenSent={Boolean(invoice.sentAt)}
              poRequiredButMissing={invoice.customer.poRequired && !invoice.poNumber}
            />
            {!paymentsFromXero && <MarkPaidForm invoiceId={invoice.id} balance={derived.balance} />}
            {org?.vatRegistered && <ReverseChargeToggle invoiceId={invoice.id} reverseCharge={invoice.reverseCharge} />}
          </CardContent>
        </Card>
      </div>

      {xeroView && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Xero</CardTitle></CardHeader>
          <CardContent>
            <XeroInvoicePanel
              invoiceId={invoice.id}
              customerId={invoice.customer.id}
              xeroUrl={xeroView.xeroInvoiceId ? xeroInvoiceUrl(xeroView.xeroInvoiceId) : null}
              view={{
                linked: xeroView.linked,
                xeroStatus: xeroView.xeroStatus,
                xeroSyncedAt: xeroView.xeroSyncedAt ? xeroView.xeroSyncedAt.toISOString() : null,
                xeroSyncError: xeroView.xeroSyncError,
                changedSincePush: xeroView.changedSincePush,
                changedAfterApproval: xeroView.changedAfterApproval,
              }}
              isAdmin={isAdmin}
              changedAfterApprovalMessage={CHANGED_AFTER_APPROVAL_MESSAGE}
            />
          </CardContent>
        </Card>
      )}

      {Boolean(invoice.sentAt) && (derived.status === "UNPAID" || derived.status === "PARTIALLY_PAID") && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Overdue reminders</CardTitle></CardHeader>
          <CardContent>
            <ChaseControls invoiceId={invoice.id} paused={Boolean(invoice.chasersPausedAt)} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-sm">Payments</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <PaymentsTable invoiceId={invoice.id} payments={invoice.payments} paymentsFromXero={paymentsFromXero} />
          {paymentsFromXero ? (
            <XeroPaymentsNotice
              invoiceId={invoice.id}
              xeroUrl={xeroView?.xeroInvoiceId ? xeroInvoiceUrl(xeroView.xeroInvoiceId) : null}
              syncedAt={xeroView?.xeroSyncedAt ? xeroView.xeroSyncedAt.toISOString() : null}
              flag={invoice.xeroPaymentFlag}
            />
          ) : (
            <RecordPaymentForm
              invoiceId={invoice.id}
              balance={derived.balance}
              cisApplies={invoice.cisApplies}
              cisExpected={invoice.cisDeductionExpected != null ? Number(invoice.cisDeductionExpected) : undefined}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm">Activity</CardTitle></CardHeader>
        <CardContent>
          <Timeline events={timeline} />
        </CardContent>
      </Card>
    </div>
  );
}
