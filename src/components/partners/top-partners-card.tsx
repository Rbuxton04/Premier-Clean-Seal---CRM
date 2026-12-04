import Link from "next/link";
import type { Sector } from "@prisma/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatGBP } from "@/lib/utils";
import { partnerTradeLabels } from "@/lib/lead-source";
import { getTopPartners } from "@/services/partner.service";

// Phase 4A, section 3.5 -- top 5 referral partners by value won (enquiries
// from the last 12 months) and how many active partners have gone quiet.

export async function TopPartnersCard({ sector }: { sector?: Sector }): Promise<JSX.Element | null> {
  const data = await getTopPartners(12, 5, sector).catch((err) => {
    console.error("Top partners failed", err);
    return null;
  });
  if (!data) return null;
  const { top, quietCount } = data;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base">Top referral partners <span className="text-xs font-normal text-muted-foreground">(last 12 months)</span></CardTitle>
        <Link href="/partners" className="text-sm text-primary hover:underline">All partners</Link>
      </CardHeader>
      <CardContent className="space-y-3">
        {top.length === 0 ? (
          <p className="text-sm text-muted-foreground">No partner-referred enquiries in the last 12 months yet. Pick the partner as the source on each enquiry they send.</p>
        ) : (
          <ol className="space-y-2">
            {top.map((p, i) => (
              <li key={p.id} className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0">
                  <span className="mr-1 text-muted-foreground">{i + 1}.</span>
                  <Link href={`/partners/${p.id}`} className="font-medium text-primary hover:underline">{p.name}</Link>
                  <span className="ml-1 text-xs text-muted-foreground">{partnerTradeLabels[p.trade]} · {p.stats.enquiries} referred · {p.stats.jobsWon} won</span>
                </span>
                <span className="shrink-0 tabular-nums">{formatGBP(p.stats.completedValue)}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="text-xs text-muted-foreground">
          Value won = price of completed jobs.{" "}
          {quietCount > 0 ? (
            <Link href="/follow-ups?source=PARTNER" className="font-medium text-amber-700 underline dark:text-amber-400">{quietCount} active {quietCount === 1 ? "partner has" : "partners have"} gone quiet</Link>
          ) : (
            "No active partners have gone quiet."
          )}
        </p>
      </CardContent>
    </Card>
  );
}
