"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { BulkHotelRow } from "@/services/prospect.service";
import { bulkAddHotelProspectsAction } from "../actions";

export function BulkHotelPicker({ hotels }: { hotels: BulkHotelRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<Set<string>>(new Set(hotels.map((h) => h.id)));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const all = picked.size === hotels.length;
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        start(async () => {
          const r = await bulkAddHotelProspectsAction({ hotelPropertyIds: Array.from(picked) });
          setMsg({ ok: r.ok, text: r.message });
          if (r.ok) {
            router.push("/outreach");
            router.refresh();
          }
        });
      }}
    >
      <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
        <Checkbox checked={all} onChange={() => setPicked(all ? new Set() : new Set(hotels.map((h) => h.id)))} aria-label="Select all hotels" /> Select all ({hotels.length})
      </label>
      <ul className="divide-y rounded-md border">
        {hotels.map((h) => (
          <li key={h.id}>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 p-2.5 text-sm hover:bg-accent/50">
              <Checkbox className="mt-0.5" checked={picked.has(h.id)} onChange={() => toggle(h.id)} />
              <span className="min-w-0">
                <span className="font-medium">{h.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {[h.town, h.region, h.postcode].filter(Boolean).join(", ")}
                  {h.groupName && ` · ${h.groupName}`}
                  {h.totalBedrooms != null && ` · ${h.totalBedrooms} rooms`}
                  {h.siteContactName && ` · ${h.siteContactName}`}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || picked.size === 0}>{pending ? "Adding…" : `Add ${picked.size} as prospect${picked.size === 1 ? "" : "s"}`}</Button>
        {msg && <p role="status" className={msg.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>{msg.text}</p>}
      </div>
    </form>
  );
}
