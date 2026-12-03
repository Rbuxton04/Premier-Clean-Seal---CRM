import Link from "next/link";
import type { Sector } from "@prisma/client";
import { BrandSwoosh } from "@/components/shell/brand-swoosh";
import { Badge } from "@/components/ui/badge";
import { listInvoices } from "@/services/invoice.service";
import { listCustomers } from "@/services/customer.service";
import { paymentStatuses } from "@/validators/job";
import type { InvoiceListItem } from "@/services/invoice.service";
import { getCurrentUser } from "@/lib/auth";
import { canViewFinancials, hasRole } from "@/lib/permissions";
import { InvoicesTable } from "./invoices-table";
import { isXeroLinked } from "@/services/xero-connection.service";
import { SectorFilterNotice } from "@/components/sector-filter-notice";
import { getSectorFilter } from "@/lib/sector-filter";
import { InvoiceFilters } from "./invoice-filters";
import { invoicePeriodPresets, resolveInvoicePeriod, type InvoicePeriodPreset } from "./invoice-period";

export const dynamic = "force-dynamic";

type InvoicesSearchParams = { period?: string; from?: string; to?: string; customerId?: string; status?: string; q?: string; xero?: string };

async function loadInvoices(searchParams: InvoicesSearchParams, sector?: Sector) {
  const preset = (invoicePeriodPresets.find((p) => p === searchParams.period) ?? "all") as InvoicePeriodPreset;
  const range = resolveInvoicePeriod(preset, searchParams.from, searchParams.to);
  const status = paymentStatuses.find((s) => s === searchParams.status);
  const customerId = searchParams.customerId || undefined;
  const q = searchParams.q || undefined;
  const xeroFlagged = searchParams.xero === "flagged";

  try {
    const [invoices, customers] = await Promise.all([
      listInvoices({ from: range.from, to: range.to, customerId, status, q, sector, xeroFlagged }),
      listCustomers(),
    ]);
    return { invoices, customers, dbOnline: true as const };
  } catch {
    return { invoices: [] as InvoiceListItem[], customers: [] as Awaited<ReturnType<typeof listCustomers>>, dbOnline: false as const };
  }
}

export default async function InvoicesPage({ searchParams }: { searchParams: InvoicesSearchParams }) {
  const user = await getCurrentUser();
  if (!canViewFinancials(user?.roles ?? [])) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Invoices</h1>
          <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        </div>
        <Badge variant="warning">Invoices are restricted to Admin and Office roles.</Badge>
      </div>
    );
  }
  const isAdmin = hasRole(user, "ADMIN");
  const xeroOn = await isXeroLinked().catch(() => false);
  const sectorFilter = await getSectorFilter();
  const { invoices, customers, dbOnline } = await loadInvoices(searchParams, sectorFilter ?? undefined);
  const hasFilters = Boolean(
    (searchParams.period && searchParams.period !== "all") || searchParams.customerId || searchParams.status || searchParams.q || searchParams.xero === "flagged"
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Invoices</h1>
        <BrandSwoosh className="mt-1 h-2 w-40 text-brand-plum" />
        <SectorFilterNotice sector={sectorFilter} />
      </div>

      {!dbOnline && (
        <Badge variant="warning">
          Database not connected — set DATABASE_URL, then run: npx prisma migrate dev &amp;&amp; npm run db:seed
        </Badge>
      )}

      {dbOnline && (
        <>
          <InvoiceFilters customers={customers.map((c) => ({ id: c.id, name: c.name, company: c.company }))} />
          <p className="text-xs text-muted-foreground">
            Showing {invoices.length} invoice{invoices.length === 1 ? "" : "s"}
            {hasFilters ? " matching your filters" : ""}.
          </p>
          {searchParams.xero === "flagged" && (
            <p className="text-xs text-amber-700">
              Only invoices the Xero payment sync flagged for a check.{" "}
              <Link href="/invoices" className="text-primary underline">Show all invoices</Link>
            </p>
          )}
        </>
      )}

      {dbOnline && (
        invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {hasFilters ? "No invoices match your filters." : "No invoices yet — these are raised automatically when a job is completed."}
          </p>
        ) : (
          <InvoicesTable invoices={invoices} isAdmin={isAdmin} xeroOn={xeroOn} />
        )
      )}
    </div>
  );
}
