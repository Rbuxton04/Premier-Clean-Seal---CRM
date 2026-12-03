"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sendInvoiceAction, type SendInvoiceState } from "./actions";

export function SendInvoiceButton({
  invoiceId,
  hasBeenSent,
  poRequiredButMissing,
}: {
  invoiceId: string;
  hasBeenSent: boolean;
  /** Phase 2A, section 3 -- the customer has poRequired set, but this invoice has no PO recorded yet. */
  poRequiredButMissing: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SendInvoiceState>(null);

  function handleClick() {
    if (poRequiredButMissing && !window.confirm("This customer requires a PO/order number, and none has been recorded on this invoice yet. Send anyway?")) {
      return;
    }
    setResult(null);
    startTransition(async () => {
      const r = await sendInvoiceAction(invoiceId);
      setResult(r);
      router.refresh();
    });
  }

  return (
    <div className="space-y-1.5">
      <Button type="button" variant="outline" size="sm" onClick={handleClick} disabled={pending}>
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
        {pending ? "Sending…" : hasBeenSent ? "Resend by email" : "Send by email"}
      </Button>
      {result && !result.ok && <p className="text-xs text-destructive">{result.message}</p>}
      {result && result.ok && result.emailed && <p className="text-xs text-emerald-600">Sent to {result.to}.</p>}
      {result && result.ok && result.xero && (
        <p className={result.xero.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>Xero: {result.xero.message}</p>
      )}
      {result && result.ok && !result.emailed && !result.to && (
        <p className="text-xs text-muted-foreground">
          This customer has no email on file -- download the PDF to send it another way:{" "}
          <a href={result.pdfHref} target="_blank" rel="noreferrer" className="text-primary underline">Download PDF</a>
        </p>
      )}
      {result && result.ok && !result.emailed && result.to && (
        <p className="text-xs text-destructive">
          Could not send automatically -- download the PDF to send it manually:{" "}
          <a href={result.pdfHref} target="_blank" rel="noreferrer" className="text-primary underline">Download PDF</a>
        </p>
      )}
    </div>
  );
}
