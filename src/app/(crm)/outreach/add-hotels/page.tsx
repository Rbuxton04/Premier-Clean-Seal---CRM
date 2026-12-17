import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listHotelsWithoutProspect } from "@/services/prospect.service";
import { BulkHotelPicker } from "./bulk-hotel-picker";

export const dynamic = "force-dynamic";

// Phase 4B, section 1 -- bulk "Add as prospects" from the hotels you already
// track: only hotels with no customer and no prospect yet are offered.
export default async function AddHotelsPage() {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "prospects", "create"))) return <p className="p-4 text-sm">You can&apos;t add prospects.</p>;
  const hotels = await listHotelsWithoutProspect();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/outreach" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to outreach
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Add hotels as prospects</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 text-sm text-muted-foreground">
          Hotels on the <Link href="/properties" className="text-primary underline">Properties</Link> pages with no customer and no prospect yet. Each one picked becomes a
          &quot;To contact&quot; prospect, with the hotel&apos;s name, town, rooms and site contact filled in.
        </p>
      </div>
      <Card>
        <CardContent className="pt-5">
          {hotels.length === 0 ? (
            <p className="text-sm text-muted-foreground">Every hotel you track is already a customer or a prospect.</p>
          ) : (
            <BulkHotelPicker hotels={hotels} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
