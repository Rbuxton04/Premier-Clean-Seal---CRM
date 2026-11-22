"use client";

import { useState, useTransition } from "react";
import { sectors, sectorLabels, type Sector } from "@/lib/sector";
import { changeInvoiceSectorAction } from "./actions";

/** Inline Domestic/Commercial select on an invoice row -- see changeInvoiceSectorAction's comment on why there's no dedicated detail page for this to live on instead. */
export function InvoiceSectorCell({ invoiceId, sector }: { invoiceId: string; sector: Sector }) {
  const [value, setValue] = useState(sector);
  const [pending, startTransition] = useTransition();

  return (
    <select
      value={value}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value as Sector;
        setValue(next);
        startTransition(async () => {
          const result = await changeInvoiceSectorAction(invoiceId, next);
          if (result && !result.ok) setValue(sector); // revert on failure (e.g. no permission)
        });
      }}
      className="h-7 rounded border border-input bg-background px-1.5 text-xs"
      aria-label="Sector"
    >
      {sectors.map((s) => <option key={s} value={s}>{sectorLabels[s]}</option>)}
    </select>
  );
}
