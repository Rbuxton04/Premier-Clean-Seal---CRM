import Link from "next/link";
import { cn } from "@/lib/utils";
import type { SectorSplitPreset } from "@/services/sector-split.service";

const presets: Array<{ value: SectorSplitPreset; label: string }> = [
  { value: "month", label: "This month" },
  { value: "last3months", label: "Last 3 months" },
  { value: "last12months", label: "Last 12 months" },
  { value: "ytd", label: "Year to date" },
];

export function SectorSplitPeriodSelector({ current }: { current: SectorSplitPreset }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {presets.map((p) => (
        <Link
          key={p.value}
          href={`/dashboard?splitPeriod=${p.value}`}
          className={cn(
            "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
            current === p.value ? "border-brand-plum bg-brand-plum text-white" : "text-muted-foreground hover:bg-accent"
          )}
        >
          {p.label}
        </Link>
      ))}
    </div>
  );
}
