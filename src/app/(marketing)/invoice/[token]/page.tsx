import { notFound } from "next/navigation";
import { FileDown } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { formatGBP } from "@/lib/utils";
import { getInvoiceByToken } from "@/services/invoice.service";
import { deriveInvoiceStatus } from "@/lib/invoice-payment-math";

export const dynamic = "force-dynamic";

/**
 * Public, read-only invoice view behind the unguessable view token sent in
 * "Send by email" (Phase 2A, section 1) -- no login needed, same pattern as
 * /quote/[token], just without an approval action since an invoice needs
 * no customer decision, only viewing/downloading.
 */
export default async function InvoiceViewPage({ params }: { params: { token: string } }) {
  const invoice = await getInvoiceByToken(params.token);
  if (!invoice) notFound();

  const derived = deriveInvoiceStatus(
    Number(invoice.amount),
    invoice.payments.map((p) => ({ amount: Number(p.amount), cisDeducted: Number(p.cisDeducted), paidOn: p.paidOn, deletedAt: p.deletedAt }))
  );
  const pdfHref = `/api/public/invoices/${params.token}/pdf`;

  return (
    <div className="container max-w-2xl py-10">
      <h1 className="font-display text-2xl font-semibold tracking-tight">Invoice {invoice.invoiceNumber}</h1>
      <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />

      <div className="mt-6 space-y-4 rounded-lg border p-5">
        <div>
          <p className="text-sm font-medium">{invoice.customer.name}</p>
          {invoice.customer.company && <p className="text-sm text-muted-foreground">{invoice.customer.company}</p>}
        </div>

        <div className="grid grid-cols-2 gap-3 text-sm">
          <div><p className="text-muted-foreground">Issued</p><p>{new Date(invoice.createdAt).toLocaleDateString("en-GB")}</p></div>
          <div><p className="text-muted-foreground">Due</p><p>{new Date(invoice.dueDate).toLocaleDateString("en-GB")}</p></div>
        </div>

        <div className="space-y-1 border-t pt-3 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatGBP(Number(invoice.subtotal))}</span></div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">{invoice.vatApplied ? `VAT (${Number(invoice.vatRatePercent)}%)` : "VAT"}</span>
            <span>{formatGBP(Number(invoice.vatAmount))}</span>
          </div>
          <div className="flex justify-between border-t pt-1.5 font-semibold text-base"><span>Amount due</span><span>{formatGBP(Number(invoice.amount))}</span></div>
          {derived.settled > 0 && (
            <div className="flex justify-between text-xs text-muted-foreground"><span>Paid so far</span><span>{formatGBP(derived.settled)}</span></div>
          )}
        </div>
      </div>

      <a href={pdfHref} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
        <FileDown className="h-4 w-4" /> Download as PDF
      </a>

      <p className="mt-6 text-xs text-muted-foreground">
        Questions about this invoice? Please get in touch with Premier Clean &amp; Seal directly.
      </p>
    </div>
  );
}
