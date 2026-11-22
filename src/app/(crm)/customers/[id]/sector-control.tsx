"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { sectors, sectorLabels, type Sector } from "@/lib/sector";
import { changeCustomerSectorAction, countOpenQuotesAndJobsAction } from "../actions";

/**
 * The customer detail page's Domestic/Commercial control (Sector Phase 1,
 * section 1.6) -- a customer's sector is only the default for new
 * quotes/jobs, so changing it here never touches an existing record
 * unless the cascade checkbox below is ticked. Separate from the general
 * CustomerForm edit form (which only ever handles name/contact/notes) so
 * this cascade-offer flow stays in one well-tested place.
 */
export function SectorControl({ customerId, sector }: { customerId: string; sector: Sector }) {
  const [pending, startTransition] = useTransition();
  const [picked, setPicked] = useState<Sector | null>(null);
  const [openCounts, setOpenCounts] = useState<{ quotes: number; jobs: number } | null>(null);
  const [cascade, setCascade] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [current, setCurrent] = useState(sector);

  function pick(next: Sector) {
    if (next === current) return;
    setPicked(next);
    setMessage(null);
    setCascade(false);
    startTransition(async () => {
      const counts = await countOpenQuotesAndJobsAction(customerId);
      setOpenCounts(counts);
    });
  }

  function cancel() {
    setPicked(null);
    setOpenCounts(null);
  }

  function confirm() {
    if (!picked) return;
    startTransition(async () => {
      const formData = new FormData();
      formData.set("sector", picked);
      if (cascade) formData.set("cascade", "on");
      const result = await changeCustomerSectorAction(customerId, null, formData);
      if (result?.ok) {
        setCurrent(picked);
        setPicked(null);
        setOpenCounts(null);
        setMessage(result.message);
      } else {
        setMessage(result?.message ?? "Could not change the sector.");
      }
    });
  }

  return (
    <div className="space-y-1.5">
      <div className="flex gap-1 rounded-md bg-muted p-0.5 text-xs">
        {sectors.map((s) => (
          <button
            key={s}
            type="button"
            disabled={pending}
            onClick={() => pick(s)}
            className={`rounded px-2.5 py-1 font-medium ${current === s && !picked ? "bg-card shadow-sm" : "text-muted-foreground"}`}
          >
            {sectorLabels[s]}
          </button>
        ))}
      </div>

      {picked && (
        <div className="space-y-2 rounded-md border bg-muted/30 p-2.5 text-xs">
          <p>Set this customer's default sector to <strong>{sectorLabels[picked]}</strong>?</p>
          {openCounts && (openCounts.quotes > 0 || openCounts.jobs > 0) && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={cascade} onChange={(e) => setCascade(e.target.checked)} />
              Also change {openCounts.quotes} open quote{openCounts.quotes === 1 ? "" : "s"} and {openCounts.jobs} open job{openCounts.jobs === 1 ? "" : "s"}
            </label>
          )}
          <p className="text-muted-foreground">Completed jobs and issued invoices are never changed automatically.</p>
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={pending} onClick={confirm}>{pending ? "Saving…" : "Confirm"}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={cancel}>Cancel</Button>
          </div>
        </div>
      )}

      {message && <p className="text-xs text-muted-foreground">{message}</p>}
    </div>
  );
}
