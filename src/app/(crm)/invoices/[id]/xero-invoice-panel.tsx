"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RecordActionButton } from "@/components/record-action-button";
import { XeroContactPicker } from "@/components/xero/contact-picker";
import { sendToXeroAction, unlinkFromXeroAction } from "./actions";

type View = {
  linked: boolean;
  xeroStatus: string | null;
  xeroSyncedAt: string | null;
  xeroSyncError: string | null;
  changedSincePush: boolean;
  changedAfterApproval: boolean;
};

/** Phase 2B, section 4 -- the invoice's Xero copy: status, Send/Update, warnings, Open in Xero. Rendered only when Xero is connected. */
export function XeroInvoicePanel({ invoiceId, customerId, xeroUrl, view, isAdmin, changedAfterApprovalMessage }: {
  invoiceId: string;
  customerId: string;
  xeroUrl: string | null;
  view: View;
  isAdmin: boolean;
  changedAfterApprovalMessage: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pickContact, setPickContact] = useState(false);

  function send() {
    setMessage(null);
    startTransition(async () => {
      const r = await sendToXeroAction(invoiceId);
      setMessage({ ok: r.ok, text: r.message });
      setPickContact(Boolean(r.needsContact));
      router.refresh();
    });
  }

  const status = view.xeroStatus;
  const isDraft = status === "DRAFT";
  const label = !view.linked ? "Send to Xero" : isDraft && view.changedSincePush ? "Update Xero draft" : "Check Xero copy";
  const needsContact = !view.linked && /Choose which Xero contact/.test(view.xeroSyncError ?? "");

  return (
    <div className="space-y-3">
      {view.changedAfterApproval && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          <span>{changedAfterApprovalMessage}</span>
          {xeroUrl && (
            <Button asChild size="sm" variant="outline">
              <a href={xeroUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Open in Xero</a>
            </Button>
          )}
        </div>
      )}
      {view.xeroSyncError && !view.changedAfterApproval && (
        <p role="alert" className="text-sm text-destructive">{view.xeroSyncError}</p>
      )}
      {view.linked && isDraft && view.changedSincePush && (
        <p className="text-sm text-muted-foreground">Changed since it went to Xero -- the Xero draft will be updated.</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant={view.linked ? "outline" : "default"} onClick={send} disabled={pending}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          {pending ? "Talking to Xero…" : label}
        </Button>
        {view.linked && xeroUrl && (
          <Button asChild size="sm" variant="ghost">
            <a href={xeroUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Open in Xero</a>
          </Button>
        )}
        {(needsContact || pickContact) && !view.linked && (
          <Button type="button" size="sm" variant="outline" onClick={() => setPickContact((v) => !v)}>Choose Xero contact</Button>
        )}
        {isAdmin && view.linked && (
          <RecordActionButton
            label="Unlink from Xero"
            pendingLabel="Unlinking…"
            variant="ghost"
            confirmMessage="Forget this invoice's link to Xero? Nothing in Xero changes. Only do this if the link is wrong, or the Xero copy was voided and you want to send this invoice as new."
            action={() => unlinkFromXeroAction(invoiceId)}
          />
        )}
      </div>
      {view.xeroSyncedAt && <p className="text-xs text-muted-foreground">Last checked with Xero {new Date(view.xeroSyncedAt).toLocaleString("en-GB")}</p>}
      {message && <p role="status" className={message.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{message.text}</p>}

      {pickContact && !view.linked && (
        <div className="space-y-2">
          <p className="text-sm">Which Xero contact is this customer? Pick one (or create a new one), then press Send to Xero again.</p>
          <XeroContactPicker customerId={customerId} onLinked={() => setPickContact(false)} onCancel={() => setPickContact(false)} />
        </div>
      )}
    </div>
  );
}
