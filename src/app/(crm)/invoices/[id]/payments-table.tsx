"use client";

import { formatGBP } from "@/lib/utils";
import { paymentMethodLabels } from "@/validators/invoice-payment";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { RecordActionButton } from "@/components/record-action-button";
import { undoPaymentAction } from "./actions";
import type { InvoicePaymentItem } from "@/services/invoice.service";

export function PaymentsTable({ invoiceId, payments, paymentsFromXero = false }: {
  invoiceId: string;
  payments: InvoicePaymentItem[];
  /** Phase 2B, section 5 -- rows the Xero sync owns show "From Xero" instead of Undo. */
  paymentsFromXero?: boolean;
}) {
  if (payments.length === 0) {
    return <p className="text-sm text-muted-foreground">No payments recorded yet.</p>;
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Method</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          <TableHead className="text-right">CIS deducted</TableHead>
          <TableHead>Reference</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {payments.map((p) => (
          <TableRow key={p.id} className={p.deletedAt ? "opacity-50" : undefined}>
            <TableCell>{new Date(p.paidOn).toLocaleDateString("en-GB")}</TableCell>
            <TableCell>{paymentMethodLabels[p.method]}</TableCell>
            <TableCell className="text-right">{formatGBP(Number(p.amount))}</TableCell>
            <TableCell className="text-right">{Number(p.cisDeducted) > 0 ? formatGBP(Number(p.cisDeducted)) : "—"}</TableCell>
            <TableCell>{p.reference || "—"}</TableCell>
            <TableCell>
              {p.deletedAt ? (
                <Badge variant="outline">{p.source === "XERO" ? "Removed in Xero" : "Undone"}</Badge>
              ) : p.source === "XERO" && paymentsFromXero ? (
                <Badge variant="secondary">From Xero</Badge>
              ) : (
                <RecordActionButton
                  label="Undo"
                  confirmMessage="Undo this payment? The invoice's balance and status will be recalculated."
                  action={() => undoPaymentAction(invoiceId, p.id)}
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
