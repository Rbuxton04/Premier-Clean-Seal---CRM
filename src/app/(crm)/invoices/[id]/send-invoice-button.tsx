"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sendInvoiceAction, type SendInvoiceState } from "./actions";

export function SendInvoiceButton({ invoiceId, hasBeenSent }: { invoiceId: string; hasBeenSent: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SendInvoiceState>(null);

  function handleClick() {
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
