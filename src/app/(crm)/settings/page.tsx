import { getOrgSettings } from "@/lib/settings";
import { getCurrentUser } from "@/lib/auth";
import { hasRole, hasAnyRole } from "@/lib/permissions";
import { SettingsForm } from "./settings-form";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  try {
    const org = await getOrgSettings();
    const user = await getCurrentUser();
    const isAdmin = hasRole(user, "ADMIN");
    const canEditSectorDefaults = hasAnyRole(user, ["ADMIN", "OFFICE"]);
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Settings</h1>
          <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
          <p className="mt-2 text-sm text-muted-foreground">{org.name}</p>
        </div>
        <a href="/settings/tags" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
          <p className="font-medium">Client tags →</p>
          <p className="text-sm text-muted-foreground">Create and manage groups like Contractor and Domestic to organise and filter clients.</p>
        </a>
        {canEditSectorDefaults && (
          <>
            <a href="/settings/sector-defaults" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Domestic &amp; commercial defaults →</p>
              <p className="text-sm text-muted-foreground">Per-sector quote terms, deposit, invoice due days, warranty, and marketing reminders.</p>
            </a>
            <a href="/settings/crew" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Crew &amp; working days →</p>
              <p className="text-sm text-muted-foreground">Working days, hours per man-day, bank holidays, and days off.</p>
            </a>
            <a href="/settings/quote-follow-ups" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Quote follow-ups →</p>
              <p className="text-sm text-muted-foreground">Call reminders and optional customer emails when a sent quote hasn&apos;t had a reply.</p>
            </a>
            <a href="/settings/outreach" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Outreach →</p>
              <p className="text-sm text-muted-foreground">When to call after an email, the email templates you copy from, and weekly outreach targets.</p>
            </a>
            <a href="/settings/reviews" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Reviews →</p>
              <p className="text-sm text-muted-foreground">Ask customers for a Google review after a completed job: your link, timing and wording.</p>
            </a>
            <a href="/settings/invoicing" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Invoicing →</p>
              <p className="text-sm text-muted-foreground">Day rate, business &amp; CIS details, bank details, and overdue reminders.</p>
            </a>
          </>
        )}
        {isAdmin && (
          <>
            <a href="/settings/lead-sources" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Lead sources →</p>
              <p className="text-sm text-muted-foreground">Where enquiries come from: rename, add, reorder or switch off sources, and when to flag quiet partners.</p>
            </a>
            <a href="/settings/staff" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Staff &amp; roles →</p>
              <p className="text-sm text-muted-foreground">Manage who has access and what they can do.</p>
            </a>
            <a href="/settings/integrations" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Integrations →</p>
              <p className="text-sm text-muted-foreground">Connect Xero: send invoices to Xero and bring payments back.</p>
            </a>
            <a href="/settings/audit" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Audit log →</p>
              <p className="text-sm text-muted-foreground">Reverse-chronological record of who did what.</p>
            </a>
            <a href="/settings/security" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Go-live readiness →</p>
              <p className="text-sm text-muted-foreground">Checklist covering sign-in, backups, and data protection before storing real customer data.</p>
            </a>
            <a href="/settings/deleted" className="block max-w-2xl rounded-lg border p-4 hover:bg-accent/40 transition-colors">
              <p className="font-medium">Deleted items →</p>
              <p className="text-sm text-muted-foreground">Restore a soft-deleted job, quote, or invoice.</p>
            </a>
          </>
        )}
        <SettingsForm
          defaults={{
            vatRegistered: org.vatRegistered,
            vatRatePercent: Number(org.vatRatePercent),
            vatNumber: org.vatNumber ?? "",
            defaultWarrantyMonths: org.defaultWarrantyMonths,
            defaultReminderMonths: org.defaultReminderMonths,
            quoteNumberFormat: org.quoteNumberFormat,
            invoiceNumberFormat: org.invoiceNumberFormat,
          }}
        />
      </div>
    );
  } catch {
    return (
      <div className="space-y-3">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Settings</h1>
        <Badge variant="warning">
          Database not connected — set DATABASE_URL, then run: npx prisma migrate dev &amp;&amp; npm run db:seed
        </Badge>
      </div>
    );
  }
}
