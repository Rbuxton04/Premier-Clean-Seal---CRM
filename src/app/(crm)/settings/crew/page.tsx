import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { getCrewSettings } from "@/services/crew.service";
import { getBankHolidays } from "@/services/bank-holiday.service";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RecordActionButton } from "@/components/record-action-button";
import { CrewSettingsForm } from "./crew-settings-form";
import { refreshBankHolidaysAction } from "./actions";

export const dynamic = "force-dynamic";

/** Phase 3, section 1.2 -- Settings -> Crew & working days. Admin/Office. */
export default async function CrewSettingsPage() {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) redirect("/settings");

  const [settings, bh] = await Promise.all([getCrewSettings(), getBankHolidays()]);
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = bh.events.filter((e) => e.date >= today).slice(0, 8);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to settings
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Crew &amp; working days</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Who works on the tools is set per person on <Link href="/settings/staff" className="text-primary underline">Staff &amp; roles</Link>.
          Holidays and other days off are on <Link href="/days-off" className="text-primary underline">Days off</Link>.
        </p>
      </div>

      <CrewSettingsForm defaults={{ workingWeekdays: settings.workingWeekdays, workingDayHours: settings.workingDayHours, countBankHolidays: settings.countBankHolidays, planMetresPerManDay: settings.planMetresPerManDay, planBathroomsPerManDay: settings.planBathroomsPerManDay }} />

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Bank holidays (England &amp; Wales)</CardTitle>
          <CardDescription>
            From GOV.UK&apos;s official list, refreshed automatically about once a month.
            {bh.fetchedAt ? ` Last updated ${bh.fetchedAt.toLocaleDateString("en-GB")}.` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!bh.fetchedAt && (
            <p role="status" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
              No bank holidays known yet -- the list couldn&apos;t be fetched from GOV.UK{bh.error ? ` (${bh.error})` : ""}. Until it can,
              every weekday counts as a working day. Nothing else is affected.
            </p>
          )}
          {bh.fetchedAt && bh.error && (
            <p role="status" className="text-xs text-muted-foreground">The last refresh failed ({bh.error}); using the list from {bh.fetchedAt.toLocaleDateString("en-GB")}.</p>
          )}
          {upcoming.length > 0 && (
            <ul className="space-y-1 text-sm">
              {upcoming.map((e) => (
                <li key={e.date} className="flex justify-between gap-4">
                  <span>{e.title}</span>
                  <span className="text-muted-foreground">{new Date(`${e.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</span>
                </li>
              ))}
            </ul>
          )}
          <RecordActionButton label="Refresh now" pendingLabel="Fetching…" variant="outline" icon={<RefreshCw className="h-3.5 w-3.5" />} action={refreshBankHolidaysAction} />
        </CardContent>
      </Card>
    </div>
  );
}
