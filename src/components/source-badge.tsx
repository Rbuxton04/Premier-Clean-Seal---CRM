import Link from "next/link";
import { Handshake, HelpCircle, Megaphone } from "lucide-react";
import { cn } from "@/lib/utils";

// Phase 4A, section 2 -- "where this came from" chip for enquiry cards and
// the enquiry, customer and quote headers. Pure presentational.

export function SourceBadge({
  source,
  partner,
  referrerName,
  className,
  linkPartner = true,
  compact = false,
}: {
  source: { name: string } | null;
  partner?: { id: string; name: string } | null;
  referrerName?: string | null;
  className?: string;
  linkPartner?: boolean;
  compact?: boolean;
}) {
  if (!source) {
    return (
      <span className={cn("inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground", className)}>
        <HelpCircle className="h-3 w-3" aria-hidden /> Unknown source
      </span>
    );
  }
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1 rounded-full bg-brand-plum/10 px-2 py-0.5 text-[11px] font-medium text-brand-plum", className)}>
      {partner ? <Handshake className="h-3 w-3" aria-hidden /> : <Megaphone className="h-3 w-3" aria-hidden />}
      <span>{compact && partner ? "" : source.name}</span>
      {partner &&
        (linkPartner ? (
          <Link href={`/partners/${partner.id}`} className="underline-offset-2 hover:underline">{compact ? partner.name : `· ${partner.name}`}</Link>
        ) : (
          <span>{compact ? partner.name : `· ${partner.name}`}</span>
        ))}
      {!partner && referrerName && <span className="font-normal">· “{referrerName}”</span>}
    </span>
  );
}
