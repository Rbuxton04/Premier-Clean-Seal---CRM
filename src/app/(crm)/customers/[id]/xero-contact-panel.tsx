"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RecordActionButton } from "@/components/record-action-button";
import { XeroContactPicker } from "@/components/xero/contact-picker";
import { unlinkXeroContactAction } from "./xero-actions";

/** Phase 2B, section 3 -- only rendered when Xero is connected. */
export function XeroContactPanel({ customerId, xeroContactId, xeroContactName, xeroContactUrl }: {
  customerId: string;
  xeroContactId: string | null;
  xeroContactName: string | null;
  xeroContactUrl: string | null;
}) {
  const [picking, setPicking] = useState(false);

  return (
    <div className="space-y-2 rounded-lg border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Xero contact</p>
          {xeroContactId ? (
            <p className="text-sm font-medium">{xeroContactName ?? xeroContactId}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Not linked yet -- matched automatically the first time an invoice goes to Xero.</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {xeroContactId && xeroContactUrl && (
            <Button asChild size="sm" variant="ghost">
              <a href={xeroContactUrl} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Open in Xero</a>
            </Button>
          )}
          {!picking && (
            <Button type="button" size="sm" variant="outline" onClick={() => setPicking(true)}>
              {xeroContactId ? "Change" : "Find in Xero"}
            </Button>
          )}
          {xeroContactId && (
            <RecordActionButton
              label="Unlink"
              pendingLabel="Unlinking…"
              confirmMessage="Unlink this customer from their Xero contact? Invoices already in Xero aren't changed; the next one sent will look the contact up again."
              action={() => unlinkXeroContactAction(customerId)}
            />
          )}
        </div>
      </div>
      {picking && (
        <XeroContactPicker
          customerId={customerId}
          onLinked={() => setPicking(false)}
          onCancel={() => setPicking(false)}
        />
      )}
    </div>
  );
}
