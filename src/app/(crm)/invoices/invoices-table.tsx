"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormState, useFormStatus } from "react-dom";
import { FileDown } from "lucide-react";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { formatGBP } from "@/lib/utils";
import { paymentStatusLabels } from "@/validators/job";
import { paymentMethods, paymentMethodLabels } from "@/validators/invoice-payment";
import type { InvoiceListItem } from "@/services/invoice.service";
import { InvoiceSectorCell } from "./invoice-sector-cell";
import { DeleteInvoiceButton } from "./delete-invoice-button";
import { bulkMarkInvoicesPaidAction, bulkSendToXeroAction, type BulkMarkPaidState } from "./actions";
import { XeroStatusChip } from "@/components/xero/xero-status-chip";

function BulkSaveButton({ count }: { count: number }) {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" disabled={pending || count === 0}>{pending ? "Marking…" : `Mark ${count} selected as paid`}</Button>;
}

export function InvoicesTable({ invoices, isAdmin, xeroOn = false }: { invoices: InvoiceListItem[]; isAdmin: boolean; xeroOn?: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [state, formAction] = useFormState<BulkMarkPaidState, FormData>(bulkMarkInvoicesPaidAction, null);
  const [xeroPending, startXero] = useTransition();
  const [xeroResult, setXeroResult] = useState<{ ok: boolean; message: string } | null>(null);

  // With Xero connected, any invoice can be selected for "Send to Xero";
  // otherwise only unpaid ones (the bulk mark-paid bar is all there is).
  const eligible = xeroOn ? invoices : invoices.filter((inv) => inv.status !== "PAID");

  function sendSelectedToXero() {
    setXeroResult(null);
    startXero(async () => {
      setXeroResult(await bulkSendToXeroAction(Array.from(selected)));
      router.refresh();
    });
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAll() {
    setSelected((prev) => (prev.size === eligible.length ? new Set() : new Set(eligible.map((i) => i.id))));
  }

  return (
    <form action={formAction} className="space-y-3">
      {selected.size > 0 && (
        <div className="flex flex-wrap items-end gap-3 rounded-md border bg-muted/30 p-3">
          {Array.from(selected).map((id) => <input key={id} type="hidden" name="invoiceIds" value={id} />)}
          <div className="space-y-1.5">
            <Label htmlFor="bulk-paidOn">Paid on</Label>
            <Input id="bulk-paidOn" name="paidOn" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-method">Method</Label>
            <Select id="bulk-method" name="method" defaultValue="BANK_TRANSFER">
              {paymentMethods.map((m) => <option key={m} value={m}>{paymentMethodLabels[m]}</option>)}
            </Select>
          </div>
          <BulkSaveButton count={selected.size} />
          {state && <p className={state.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{state.message}</p>}
          {xeroOn && (
            <div className="flex flex-col gap-1">
              <Button type="button" size="sm" variant="outline" onClick={sendSelectedToXero} disabled={xeroPending || selected.size === 0}>
                {xeroPending ? "Sending to Xero…" : `Send ${selected.size} selected to Xero`}
              </Button>
              {xeroResult && <p role="status" className={xeroResult.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{xeroResult.message}</p>}
            </div>
          )}
        </div>
      )}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8">
              <input
                type="checkbox"
                aria-label="Select all eligible invoices"
                checked={eligible.length > 0 && selected.size === eligible.length}
                onChange={toggleAll}
                className="h-4 w-4 rounded border-input accent-[#3C2263]"
              />
            </TableHead>
            <TableHead>Number</TableHead>
            <TableHead>Customer</TableHead>
            <TableHead>Job</TableHead>
            <TableHead>PO</TableHead>
            <TableHead>Due date</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Sector</TableHead>
            {xeroOn && <TableHead>Xero</TableHead>}
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {invoices.map((inv) => (
            <TableRow key={inv.id}>
              <TableCell>
                {(xeroOn || inv.status !== "PAID") && (
                  <input
                    type="checkbox"
                    aria-label={`Select invoice ${inv.invoiceNumber}`}
                    checked={selected.has(inv.id)}
                    onChange={() => toggle(inv.id)}
                    className="h-4 w-4 rounded border-input accent-[#3C2263]"
                  />
                )}
              </TableCell>
              <TableCell className="font-medium">
                <Link href={`/invoices/${inv.id}`} className="text-primary hover:underline">{inv.invoiceNumber}</Link>
              </TableCell>
              <TableCell>
                <Link href={`/customers/${inv.customer.id}`} className="text-primary hover:underline">{inv.customer.name}</Link>
              </TableCell>
              <TableCell>
                {inv.job ? <Link href={`/jobs/${inv.job.id}`} className="text-primary hover:underline">{inv.job.jobNumber}</Link> : "—"}
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">{inv.poNumber ?? "—"}</TableCell>
              <TableCell>{new Date(inv.dueDate).toLocaleDateString("en-GB")}</TableCell>
              <TableCell className="text-right">{formatGBP(Number(inv.amount))}</TableCell>
              <TableCell>
                <Badge variant="outline">{paymentStatusLabels[inv.status as keyof typeof paymentStatusLabels] ?? inv.status}</Badge>
              </TableCell>
              <TableCell>
                <InvoiceSectorCell invoiceId={inv.id} sector={inv.sector} />
              </TableCell>
              {xeroOn && (
                <TableCell>
                  <XeroStatusChip xeroInvoiceId={inv.xeroInvoiceId} xeroStatus={inv.xeroStatus} xeroSyncError={inv.xeroSyncError} xeroPaymentFlag={inv.xeroPaymentFlag} />
                </TableCell>
              )}
              <TableCell>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <a href={`/api/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer">
                      <FileDown className="h-3.5 w-3.5" /> PDF
                    </a>
                  </Button>
                  {isAdmin && <DeleteInvoiceButton invoiceId={inv.id} invoiceNumber={inv.invoiceNumber} />}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </form>
  );
}
