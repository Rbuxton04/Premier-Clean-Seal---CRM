import Link from "next/link";
import { FileDown } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { formatGBP } from "@/lib/utils";
import { getCisLedger, type CisLedgerRow } from "@/services/cis.service";

export const dynamic = "force-dynamic";

function groupByTaxYearThenMonth(rows: CisLedgerRow[]) {
  const byYear = new Map<string, { label: string; rows: CisLedgerRow[]; byMonth: Map<string, { label: string; rows: CisLedgerRow[] }> }>();
  for (const r of rows) {
    if (!byYear.has(r.taxYearKey)) byYear.set(r.taxYearKey, { label: r.taxYearLabel, rows: [], byMonth: new Map() });
    const year = byYear.get(r.taxYearKey)!;
    year.rows.push(r);
    if (!year.byMonth.has(r.taxMonthKey)) year.byMonth.set(r.taxMonthKey, { label: r.taxMonthLabel, rows: [] });
    year.byMonth.get(r.taxMonthKey)!.rows.push(r);
  }
  return Array.from(byYear.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
}

function sumBy<T>(rows: T[], pick: (r: T) => number): number {
  return +rows.reduce((sum, r) => sum + pick(r), 0).toFixed(2);
}

export default async function FinanceCisPage() {
  let rows: CisLedgerRow[] = [];
  let loadError = false;
  try {
    rows = await getCisLedger();
  } catch {
    loadError = true;
  }

  if (loadError) {
    return <p className="text-sm text-muted-foreground">Couldn&apos;t load the CIS ledger right now — try again shortly.</p>;
  }

  const years = groupByTaxYearThenMonth(rows);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle className="text-sm">CIS deductions</CardTitle>
            <CardDescription>
              Every invoice where a CIS contractor has actually deducted and paid, grouped by the HMRC
              CIS tax month (the 6th of one month to the 5th of the next). Match these against the
              monthly payment and deduction statements your contractors send you -- contractors must
              send these statements.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" asChild>
            <a href="/api/finance/cis/export">
              <FileDown className="h-3.5 w-3.5" /> Export CSV
            </a>
          </Button>
        </CardHeader>
      </Card>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No CIS deductions recorded yet.</p>
      ) : (
        years.map(([yearKey, year]) => (
          <Card key={yearKey}>
            <CardHeader>
              <CardTitle className="text-sm">Tax year {year.label}</CardTitle>
              <div className="mt-1 flex flex-wrap gap-4 text-xs text-muted-foreground">
                <span>Gross: {formatGBP(sumBy(year.rows, (r) => r.gross))}</span>
                <span>Materials: {formatGBP(sumBy(year.rows, (r) => r.materials))}</span>
                <span>Labour: {formatGBP(sumBy(year.rows, (r) => r.labour))}</span>
                <span>Deducted: {formatGBP(sumBy(year.rows, (r) => r.deducted))}</span>
                <span>Received: {formatGBP(sumBy(year.rows, (r) => r.received))}</span>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {Array.from(year.byMonth.entries())
                .sort((a, b) => (a[0] < b[0] ? 1 : -1))
                .map(([monthKey, month]) => (
                  <div key={monthKey}>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{month.label}</p>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Contractor</TableHead>
                          <TableHead>Invoice</TableHead>
                          <TableHead className="text-right">Gross</TableHead>
                          <TableHead className="text-right">Materials</TableHead>
                          <TableHead className="text-right">Labour</TableHead>
                          <TableHead className="text-right">Deducted</TableHead>
                          <TableHead className="text-right">Received</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {month.rows
                          .sort((a, b) => a.customerName.localeCompare(b.customerName))
                          .map((r) => (
                            <TableRow key={r.invoiceId}>
                              <TableCell>
                                <Link href={`/customers/${r.customerId}`} className="text-primary hover:underline">{r.customerName}</Link>
                              </TableCell>
                              <TableCell>
                                <Link href={`/invoices/${r.invoiceId}`} className="text-primary hover:underline">{r.invoiceNumber}</Link>
                              </TableCell>
                              <TableCell className="text-right">{formatGBP(r.gross)}</TableCell>
                              <TableCell className="text-right">{formatGBP(r.materials)}</TableCell>
                              <TableCell className="text-right">{formatGBP(r.labour)}</TableCell>
                              <TableCell className="text-right">{formatGBP(r.deducted)}</TableCell>
                              <TableCell className="text-right">{formatGBP(r.received)}</TableCell>
                            </TableRow>
                          ))}
                      </TableBody>
                    </Table>
                  </div>
                ))}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
