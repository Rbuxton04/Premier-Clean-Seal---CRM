import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Link2, RefreshCw, Unplug } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasRole } from "@/lib/permissions";
import { appUrl } from "@/lib/url";
import { xeroRedirectUri } from "@/lib/xero/config";
import { getOrgSettings } from "@/lib/settings";
import { getXeroStatus, type XeroStatus } from "@/services/xero-connection.service";
import { getXeroSettings, loadXeroMappingOptions, taxMappingNeedsReview } from "@/services/xero-settings.service";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RecordActionButton } from "@/components/record-action-button";
import { disconnectXeroAction, syncXeroNowAction } from "./actions";
import { listRecentXeroSyncs } from "@/services/xero-sync.service";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { ChooseTenantForm } from "./choose-tenant-form";
import { xeroCallbackMessages } from "./xero-messages";
import { XeroMappingForm } from "./mapping-form";

export const dynamic = "force-dynamic";

function fmt(d: Date | null): string {
  return d ? new Date(d).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "never";
}

function SetupSteps({ redirectUri }: { redirectUri: string }) {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
      <li>
        At <a className="text-primary hover:underline" href="https://developer.xero.com/app/manage" target="_blank" rel="noreferrer">developer.xero.com → My Apps</a>,
        create a <strong>Web app</strong> with redirect URI <code className="rounded bg-muted px-1">{redirectUri}</code>. The free Starter plan is enough.
      </li>
      <li>Copy its Client ID and generate a Client Secret.</li>
      <li>
        In Render → the web service → Environment, add <code className="rounded bg-muted px-1">XERO_CLIENT_ID</code>,{" "}
        <code className="rounded bg-muted px-1">XERO_CLIENT_SECRET</code> and <code className="rounded bg-muted px-1">XERO_TOKEN_KEY</code> (a random
        32-byte key -- see the README for the one-line command to make one). Save and let it redeploy.
      </li>
      <li>Come back here and press Connect Xero.</li>
    </ol>
  );
}

function ConnectionCard({ status, redirectUri }: { status: XeroStatus; redirectUri: string }) {
  const c = status.connection;

  if (status.state === "not-configured") {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>Xero</CardTitle>
            <Badge variant="outline">Not set up yet</Badge>
          </div>
          <CardDescription>
            Xero not set up yet. Until it is, invoices, payments and reminders work exactly as they do now. {status.configProblem}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SetupSteps redirectUri={redirectUri} />
        </CardContent>
      </Card>
    );
  }

  if (status.state === "not-connected") {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>Xero</CardTitle>
            <Badge variant="outline">Not connected</Badge>
          </div>
          <CardDescription>
            Connect your Xero organisation so invoices created here appear in Xero without retyping, and payments reconciled in Xero come back here.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild size="sm">
            <a href="/api/xero/connect"><Link2 className="h-3.5 w-3.5" /> Connect Xero</a>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (status.state === "choose-organisation" && c) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>Xero</CardTitle>
            <Badge variant="warning">Choose an organisation</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <ChooseTenantForm tenants={c.pendingTenants} />
          <RecordActionButton label="Cancel and disconnect" pendingLabel="Disconnecting…" variant="ghost" action={disconnectXeroAction} />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>Xero</CardTitle>
          {status.state === "needs-reconnect" ? <Badge variant="danger">Reconnect needed</Badge> : <Badge variant="success">Connected</Badge>}
        </div>
        <CardDescription>{c?.tenantName ?? "Xero organisation"}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[max-content_1fr]">
          <dt className="text-muted-foreground">Organisation</dt>
          <dd>{c?.tenantName ?? "—"}</dd>
          <dt className="text-muted-foreground">Connected</dt>
          <dd>{fmt(c?.connectedAt ?? null)}{c?.connectedByName ? ` by ${c.connectedByName}` : ""}</dd>
          <dt className="text-muted-foreground">Last sync</dt>
          <dd>{fmt(c?.lastSyncAt ?? null)}</dd>
          {c?.lastError && (
            <>
              <dt className="text-muted-foreground">Last problem</dt>
              <dd className="text-destructive">{c.lastError}</dd>
            </>
          )}
        </dl>
        <div className="flex flex-wrap items-start gap-3">
          {status.state === "needs-reconnect" && (
            <Button asChild size="sm">
              <a href="/api/xero/connect"><Link2 className="h-3.5 w-3.5" /> Reconnect Xero</a>
            </Button>
          )}
          {status.state === "connected" && (
            <RecordActionButton
              label="Sync now"
              pendingLabel="Syncing…"
              variant="outline"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              action={syncXeroNowAction}
            />
          )}
          <RecordActionButton
            label="Disconnect"
            pendingLabel="Disconnecting…"
            variant="outline"
            icon={<Unplug className="h-3.5 w-3.5" />}
            confirmMessage="Disconnect Xero? Nothing new will be sent to Xero and payments stop coming back until you reconnect. Invoices already in Xero stay there, and their links here are kept."
            action={disconnectXeroAction}
          />
        </div>
      </CardContent>
    </Card>
  );
}

/** Section 2 -- only once an organisation is connected (the dropdowns come from it). */
async function MappingCard() {
  const org = await getOrgSettings();
  const [settings, loaded] = await Promise.all([getXeroSettings(), loadXeroMappingOptions(Number(org.vatRatePercent))]);
  const needsReview = taxMappingNeedsReview(settings, org.vatRegistered);
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>Xero mapping</CardTitle>
          {!settings.saved && <Badge variant="warning">Not saved yet -- nothing is sent to Xero until it is</Badge>}
        </div>
        <CardDescription>Which Xero accounts and tax rates CRM invoices use. Ideally set these with your accountant.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {needsReview && (
          <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            Your VAT registration has changed since this mapping was saved -- review the tax rates below (with your accountant) and save again.
          </p>
        )}
        {loaded.ok ? (
          <XeroMappingForm settings={settings} options={loaded.options} vatRegistered={org.vatRegistered} />
        ) : (
          <p role="alert" className="text-sm text-destructive">Couldn&apos;t load accounts and tax rates from Xero: {loaded.message}</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Section 5 -- the last 20 payment-sync runs (cron and Sync now). */
async function SyncHistoryCard() {
  const runs = await listRecentXeroSyncs(20);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Payment sync history</CardTitle>
        <CardDescription>
          Payments on Xero-linked invoices come from Xero: synced daily (before overdue reminders go out), with Sync now, and when an invoice is opened.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No syncs yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Started</TableHead>
                <TableHead>Trigger</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="text-right">Checked</TableHead>
                <TableHead className="text-right">Added</TableHead>
                <TableHead className="text-right">Removed</TableHead>
                <TableHead className="text-right">To check</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">{fmt(r.startedAt)}</TableCell>
                  <TableCell>{r.trigger === "CRON" ? "Daily" : "Sync now"}</TableCell>
                  <TableCell>
                    {!r.finishedAt ? <Badge variant="outline">Running / stopped</Badge> : r.ok ? <Badge variant="success">OK</Badge> : <Badge variant="danger" title={r.error ?? undefined}>Failed</Badge>}
                    {r.error && <p className="mt-1 max-w-xs text-xs text-destructive">{r.error}</p>}
                  </TableCell>
                  <TableCell className="text-right">{r.invoicesChecked}</TableCell>
                  <TableCell className="text-right">{r.paymentsAdded}</TableCell>
                  <TableCell className="text-right">{r.paymentsRemoved}</TableCell>
                  <TableCell className="text-right">{r.invoicesFlagged}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

/** Phase 2B -- Settings -> Integrations. Admin only. */
export default async function IntegrationsPage({ searchParams }: { searchParams: { xero?: string } }) {
  const user = await getCurrentUser();
  if (!hasRole(user, "ADMIN")) redirect("/settings");

  const status = await getXeroStatus();
  const banner = searchParams.xero ? xeroCallbackMessages[searchParams.xero] : undefined;
  const redirectUri = xeroRedirectUri(appUrl());

  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to settings
        </Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Integrations</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
      </div>
      {banner && (
        <p role="status" className={banner.ok ? "max-w-2xl rounded-md bg-emerald-50 p-3 text-sm text-emerald-800" : "max-w-2xl rounded-md bg-red-50 p-3 text-sm text-red-800"}>
          {banner.text}
        </p>
      )}
      <div className="max-w-3xl space-y-6">
        <ConnectionCard status={status} redirectUri={redirectUri} />
        {status.state === "connected" && <MappingCard />}
        {(status.state === "connected" || status.state === "needs-reconnect") && <SyncHistoryCard />}
        {status.state === "connected" && (
          <Card>
            <CardHeader>
              <CardTitle>Link existing Xero invoices</CardTitle>
              <CardDescription>
                Run once after connecting: matches invoices already in Xero to CRM invoices by number, for you to confirm, so nothing is sent twice.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild size="sm" variant="outline"><Link href="/settings/integrations/link-invoices">Open the link tool</Link></Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
