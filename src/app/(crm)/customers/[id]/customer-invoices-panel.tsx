import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatGBP } from "@/lib/utils";
import { paymentStatusLabels } from "@/validators/job";
import type { InvoiceListItem } from "@/services/invoice.service";

/** Phase 2A, section 1 -- the customer page had no invoice listing at all before this; linked here per the brief's "Link to it from... the customer page". */
export function CustomerInvoicesPanel({ invoices }: { invoices: InvoiceListItem[] }) {
  if (invoices.length === 0) {
    return <p className="text-sm text-muted-foreground">No invoices yet.</p>;
  }

  return (
    <ul className="space-y-2">
      {invoices.map((inv) => (
        <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
          <div>
            <Link href={`/invoices/${inv.id}`} className="font-medium text-primary hover:underline">{inv.invoiceNumber}</Link>
            {inv.job && <span className="ml-2 text-xs text-muted-foreground">{inv.job.jobNumber}</span>}
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span>{formatGBP(Number(inv.amount))}</span>
            <Badge variant="outline">{paymentStatusLabels[inv.status as keyof typeof paymentStatusLabels] ?? inv.status}</Badge>
          </div>
        </li>
      ))}
    </ul>
  );
}
