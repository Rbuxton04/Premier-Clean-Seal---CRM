"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { syncInvoiceFromXeroAction } from "./actions";

/**
 * Phase 2B, section 5 -- replaces "Record payment" / "Mark paid" on a
 * Xero-linked invoice: payments are reconciled in Xero and come back here.
 */
export function XeroPaymentsNotice({ invoiceId, xeroUrl, syncedAt, flag }: {
  invoiceId: string;
  xeroUrl: string | null;
  syncedAt: string | null;
  flag: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function sync() {
    setMessage(null);
    startTransition(async () => {
      const r = await syncInvoiceFromXeroAction(invoiceId);
      setMessage({ ok: r.ok, text: r.message });
      router.refresh();
    });
  }

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-sm">
      {flag && (
        <p role="alert" className="rounded-md bg-amber-50 p-2 text-amber-900">{flag}</p>
      )}
      <p>
        <span className="font-medium">Payments come from Xero.</span>{" "}
        <span className="text-muted-foreground">
          Record the payment (or CIS deduction) against this invoice in Xero, then sync.
          {syncedAt ? ` Last synced ${new Date(syncedAt).toLocaleString("en-GB")}.` : " Not synced yet."}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={sync} disabled={pending}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          {pending ? "Syncing…" : "Sync now"}
        </Button>
        {xeroUrl && (
          <Button asChild size="sm" variant="outline">
            <a href={xeroUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Open in Xero</a>
          </Button>
        )}
      </div>
      {message && (
        <p role="status" className={message.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{message.text}</p>
      )}
    </div>
  );
}
