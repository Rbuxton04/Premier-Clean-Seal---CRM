"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import type { SectorCookieValue } from "@/lib/sector";
import { setSectorFilterAction } from "./sector-switch-actions";

const OPTIONS: Array<{ value: SectorCookieValue; label: string }> = [
  { value: "all", label: "All" },
  { value: "domestic", label: "Domestic" },
  { value: "commercial", label: "Commercial" },
];

/**
 * The top-bar All/Domestic/Commercial switch (Sector Phase 1, section 2).
 * Deliberately stateless beyond the `current` prop -- clicking a segment
 * sets the cookie via a Server Action then calls router.refresh(), so the
 * server re-renders this (and every list/page below it) with the new
 * value on the same round trip, rather than keeping separate optimistic
 * client state that could drift from what's actually filtering the page.
 * `dark` swaps to light-on-dark styling for the mobile nav drawer, which
 * sits on the brand-slate-ink background rather than the topbar's card one.
 */
export function SectorSwitch({ current, dark = false }: { current: SectorCookieValue; dark?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function choose(value: SectorCookieValue) {
    if (value === current || pending) return;
    startTransition(async () => {
      await setSectorFilterAction(value);
      router.refresh();
    });
  }

  return (
    <div
      role="radiogroup"
      aria-label="Filter by sector"
      className={cn("inline-flex gap-0.5 rounded-md p-0.5 text-xs font-medium", dark ? "bg-white/10" : "bg-muted")}
    >
      {OPTIONS.map((opt) => {
        const active = current === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={pending}
            onClick={() => choose(opt.value)}
            className={cn(
              "rounded px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? dark
                  ? "bg-brand-plum text-white"
                  : "bg-card text-foreground shadow-sm"
                : dark
                  ? "text-brand-silver/80 hover:text-white"
                  : "text-muted-foreground hover:text-foreground"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
