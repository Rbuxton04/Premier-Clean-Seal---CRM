import Link from "next/link";
import { Gavel } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { TenderItem } from "@/services/tender.service";

// Phase 4B, section 4 -- "Tenders due": open tenders soonest first with a
// countdown; red under 2 days, overdue in bold. Only shown when there are any.

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function TendersCard({ tenders }: { tenders: TenderItem[] }) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Gavel className="h-4 w-4 text-brand-plum" aria-hidden /> Tenders due
          <span className="rounded-full bg-brand-plum/10 px-2 text-xs font-semibold text-brand-plum">{tenders.length}</span>
        </CardTitle>
        <Link href="/enquiries?tenders=1" className="text-xs font-medium text-primary hover:underline">All tenders →</Link>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {tenders.slice(0, 8).map((t) => (
            <li key={t.id}>
              <Link href={`/enquiries/${t.id}#tender`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 hover:bg-accent/40">
                <span className="min-w-0">
                  <span className="font-medium">{t.customerName ?? t.company ?? t.name}</span>
                  {t.reference && <span className="ml-2 text-xs text-muted-foreground">{t.reference}</span>}
                  {t.portal && <span className="block truncate text-xs text-muted-foreground">{t.portal}</span>}
                </span>
                <span className={cn("text-sm", t.urgent ? "text-red-700 dark:text-red-400" : "text-muted-foreground", t.overdue && "font-bold")}>
                  {t.countdown}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">({fmt(t.dueDate)} {t.dueTime})</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {tenders.length > 8 && <p className="pt-2 text-xs text-muted-foreground">and {tenders.length - 8} more.</p>}
      </CardContent>
    </Card>
  );
}
