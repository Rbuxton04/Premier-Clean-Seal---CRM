"use client";

import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";
import { quoteUnits, cisCategories, type LineItemInput } from "@/validators/quote";
import { createQuoteAction, updateQuoteAction, type QuoteFormState } from "./actions";
import { QuotePreview } from "./quote-preview";
import { sectors, sectorLabels, type Sector } from "@/lib/sector";
import { dayRateLineTotal, isBelowMinMetresPerOperative } from "@/lib/invoice-line-math";

type LineItemKind = LineItemInput["kind"];
type CisCategory = LineItemInput["cisCategory"];
type Row = { key: string; description: string; quantity: number; unit: string; unitPrice: number; kind: LineItemKind; cisCategory: CisCategory };

let rowSeq = 0;
function newRow(partial?: Partial<Row>): Row {
  rowSeq += 1;
  return { key: `row-${rowSeq}`, description: "", quantity: 1, unit: "each", unitPrice: 0, kind: "STANDARD", cisCategory: "LABOUR", ...partial };
}

/** Mirrors applyVat() in src/lib/settings.ts for the live preview — that
 * server-only helper can't be imported into a client component. The real,
 * persisted totals are always computed server-side via applyVat itself. */
function computeTotals(subtotal: number, org: { vatRegistered: boolean; vatRatePercent: number }) {
  const rate = org.vatRegistered ? org.vatRatePercent : 0;
  const vatAmount = +(subtotal * (rate / 100)).toFixed(2);
  return { vatApplied: org.vatRegistered, vatRatePercent: rate, vatAmount, total: +(subtotal + vatAmount).toFixed(2) };
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending}>{pending ? "Saving…" : label}</Button>;
}

/** Phase 2A, section 2.5 -- commercial-only: an explicit day-rate line (operatives x days x the owner's own rate), plus a below-125m/operative hint that only ever acts on a click, never automatically. */
function DayRateControls({
  rows,
  setRows,
  operatives,
  setOperatives,
  days,
  setDays,
  dayRatePerOperativeGbp,
  minMetresPerOperative,
  dismissedHint,
  setDismissedHint,
}: {
  rows: Row[];
  setRows: Dispatch<SetStateAction<Row[]>>;
  operatives: number;
  setOperatives: (n: number) => void;
  days: number;
  setDays: (n: number) => void;
  dayRatePerOperativeGbp: number | null;
  minMetresPerOperative: number;
  dismissedHint: boolean;
  setDismissedHint: (v: boolean) => void;
}) {
  const totalMetres = rows.filter((r) => r.unit === "metres").reduce((sum, r) => sum + r.quantity, 0);
  const hasDayRateLine = rows.some((r) => r.kind === "DAY_RATE");
  const showHint = !hasDayRateLine && !dismissedHint && isBelowMinMetresPerOperative(totalMetres, operatives, minMetresPerOperative);

  function applyDayRateLine() {
    if (dayRatePerOperativeGbp == null) return;
    const unitPrice = dayRatePerOperativeGbp;
    const quantity = operatives * days;
    const description = `Day rate — ${operatives} operative${operatives === 1 ? "" : "s"} × ${days} day${days === 1 ? "" : "s"}`;
    setRows((rs) => {
      const existingIdx = rs.findIndex((r) => r.kind === "DAY_RATE");
      if (existingIdx >= 0) {
        const next = [...rs];
        next[existingIdx] = { ...next[existingIdx], description, quantity, unit: "operative-day", unitPrice };
        return next;
      }
      return [...rs, newRow({ description, quantity, unit: "operative-day", unitPrice, kind: "DAY_RATE" })];
    });
    setDismissedHint(false);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2 rounded-md border p-2">
        <div className="space-y-1">
          <Label className="text-xs">Operatives</Label>
          <Input type="number" min="1" className="w-20" value={operatives} onChange={(e) => setOperatives(Math.max(1, Number(e.target.value)))} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Days</Label>
          <Input type="number" min="0.5" step="0.5" className="w-20" value={days} onChange={(e) => setDays(Math.max(0.5, Number(e.target.value)))} />
        </div>
        {dayRatePerOperativeGbp == null ? (
          <a href="/settings/invoicing" className="text-xs text-primary underline">Set a day rate in Settings to use this</a>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={applyDayRateLine}>
            {hasDayRateLine ? "Update day-rate line" : "Add day-rate line"}
          </Button>
        )}
      </div>

      {showHint && dayRatePerOperativeGbp != null && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
          <span>Below {minMetresPerOperative}m per operative — consider a day rate.</span>
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              if (window.confirm("Switch to a day-rate line? This adds (or replaces) a day-rate line based on the operatives/days entered.")) applyDayRateLine();
            }}
          >
            Switch to day rate
          </button>
          <button type="button" className="font-medium underline" onClick={() => setDismissedHint(true)}>Dismiss</button>
        </div>
      )}
    </div>
  );
}

export function QuoteBuilder({
  mode,
  quoteId,
  quoteNumber,
  customers,
  products,
  org,
  initial,
  takeoffId,
  sectorDefaults,
}: {
  mode: "create" | "edit";
  quoteId?: string;
  quoteNumber?: string;
  /** Set when this quote is being created from a measuring-tool takeoff -- see createQuoteAction, which links the takeoff to the new quote once created. */
  takeoffId?: string;
  customers: Array<{ id: string; name: string; company: string | null; sector: Sector }>;
  products: Array<{ id: string; manufacturer: string; name: string; colour: string }>;
  org: { vatRegistered: boolean; vatRatePercent: number; defaultWarrantyMonths: number; dayRatePerOperativeGbp: number | null; minMetresPerOperative: number };
  /** Sector Phase 1, section 5 -- only the two fields this form prefills from; invoice days/warranty/reminder/marketing-enabled live server-side only. */
  sectorDefaults: Record<Sector, { quoteTerms: string | null; depositPercent: number | null }>;
  initial: {
    customerId: string;
    enquiryId?: string;
    scopeOfWorks: string;
    terms: string;
    warrantyMonths: number;
    depositAmount?: number;
    sector: Sector;
    customerReference?: string;
    lineItems: Array<{ description: string; quantity: number; unit: string; unitPrice: number; kind?: LineItemKind; cisCategory?: CisCategory }>;
  };
}) {
  const action = mode === "create" ? createQuoteAction : updateQuoteAction.bind(null, quoteId!);
  const [state, formAction] = useFormState<QuoteFormState, FormData>(action, null);

  const [customerId, setCustomerId] = useState(initial.customerId);
  const [scopeOfWorks, setScopeOfWorks] = useState(initial.scopeOfWorks);
  const [sector, setSector] = useState<Sector>(initial.sector);
  // Once the user picks a sector explicitly, stop silently overwriting it
  // when they change the customer -- their choice wins.
  const [sectorTouched, setSectorTouched] = useState(false);
  const [terms, setTerms] = useState(initial.terms);
  const [termsTouched, setTermsTouched] = useState(false);
  const [pendingTermsSwap, setPendingTermsSwap] = useState<{ sector: Sector; terms: string } | null>(null);
  const [warrantyMonths, setWarrantyMonths] = useState(initial.warrantyMonths);
  const [depositAmount, setDepositAmount] = useState(initial.depositAmount ?? 0);
  const [depositTouched, setDepositTouched] = useState(false);
  const [customerReference, setCustomerReference] = useState(initial.customerReference ?? "");
  const [rows, setRows] = useState<Row[]>(() =>
    initial.lineItems.length > 0 ? initial.lineItems.map((i) => newRow(i)) : [newRow()]
  );
  // Phase 2A, section 2.5 -- day rate / below-125m hint, commercial quotes only.
  const [operatives, setOperatives] = useState(1);
  const [days, setDays] = useState(1);
  const [dismissedHint, setDismissedHint] = useState(false);

  // Sector Phase 1, section 5 -- a brand new quote with no terms typed yet
  // prefills from the starting sector's default, once, on mount. Nothing
  // to "offer" here (there's nothing to lose): the swap offer only kicks
  // in once the user later switches sector with real content in the box.
  useEffect(() => {
    if (mode !== "create") return;
    const d = sectorDefaults[sector].quoteTerms;
    if (d && !terms) setTerms(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const customerOptions: ComboboxOption[] = customers.map((c) => ({
    value: c.id,
    label: c.company ? `${c.name} (${c.company})` : c.name,
  }));
  const selectedCustomer = customers.find((c) => c.id === customerId);
  const [customerText, setCustomerText] = useState(selectedCustomer ? (selectedCustomer.company ? `${selectedCustomer.name} (${selectedCustomer.company})` : selectedCustomer.name) : "");

  const productOptions: ComboboxOption[] = products.map((p) => ({
    value: p.id,
    label: `${p.manufacturer} ${p.name} — ${p.colour}`,
  }));

  function updateRow(key: string, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }
  function removeRow(key: string) {
    setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key) : rs));
  }
  function moveRow(key: string, dir: -1 | 1) {
    setRows((rs) => {
      const i = rs.findIndex((r) => r.key === key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= rs.length) return rs;
      const next = [...rs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  const subtotal = useMemo(() => +rows.reduce((sum, r) => sum + r.quantity * r.unitPrice, 0).toFixed(2), [rows]);
  const totals = useMemo(() => computeTotals(subtotal, org), [subtotal, org]);

  // Sector Phase 1, section 5 -- deposit prefill tracks the sector's
  // deposit % of the running total until the user types into the deposit
  // field themselves, same "reactive until touched" pattern as the sector
  // select auto-following the picked customer above.
  useEffect(() => {
    if (mode !== "create" || depositTouched) return;
    const pct = sectorDefaults[sector].depositPercent;
    if (pct == null) return;
    setDepositAmount(+((totals.total * pct) / 100).toFixed(2));
  }, [mode, depositTouched, sector, totals.total, sectorDefaults]);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form action={formAction} className="space-y-5">
        <input type="hidden" name="customerId" value={customerId} />
        {initial.enquiryId && <input type="hidden" name="enquiryId" value={initial.enquiryId} />}
        {takeoffId && <input type="hidden" name="takeoffId" value={takeoffId} />}
        <input
          type="hidden"
          name="lineItemsJson"
          value={JSON.stringify(rows.map(({ description, quantity, unit, unitPrice, kind, cisCategory }) => ({ description, quantity, unit, unitPrice, kind, cisCategory })))}
        />

        {mode === "create" ? (
          <div className="space-y-1.5">
            <Label htmlFor="customer">Customer *</Label>
            <Combobox
              id="customer"
              options={customerOptions}
              value={customerText}
              placeholder="Search customers…"
              onChange={setCustomerText}
              onSelect={(opt) => {
                setCustomerText(opt.label);
                setCustomerId(opt.value);
                if (!sectorTouched) {
                  const picked = customers.find((c) => c.id === opt.value);
                  if (picked) setSector(picked.sector);
                }
              }}
            />
            {state?.errors?.customerId && <p className="text-xs text-destructive">{state.errors.customerId}</p>}
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label>Customer</Label>
            <p className="text-sm">{selectedCustomer ? selectedCustomer.name : "—"}</p>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="sector">Sector</Label>
          <Select
            id="sector"
            name="sector"
            value={sector}
            onChange={(e) => {
              const newSector = e.target.value as Sector;
              setSector(newSector);
              setSectorTouched(true);
              if (!termsTouched) {
                const newDefault = sectorDefaults[newSector].quoteTerms;
                if (!newDefault || newDefault === terms) {
                  setPendingTermsSwap(null);
                } else if (!terms) {
                  // Nothing typed yet -- nothing to lose, so just apply it.
                  setTerms(newDefault);
                  setPendingTermsSwap(null);
                } else {
                  setPendingTermsSwap({ sector: newSector, terms: newDefault });
                }
              }
            }}
            className="w-40"
          >
            {sectors.map((s) => <option key={s} value={s}>{sectorLabels[s]}</option>)}
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="scopeOfWorks">Scope of works *</Label>
          <Textarea id="scopeOfWorks" name="scopeOfWorks" rows={4} value={scopeOfWorks} onChange={(e) => setScopeOfWorks(e.target.value)} />
          {state?.errors?.scopeOfWorks && <p className="text-xs text-destructive">{state.errors.scopeOfWorks}</p>}
        </div>

        <div className="space-y-2">
          <Label>Line items *</Label>
          <div className="space-y-2">
            {rows.map((row, i) => (
              <div key={row.key} className="grid grid-cols-12 items-start gap-1.5 rounded-md border p-2">
                <div className="col-span-12 sm:col-span-5">
                  <Combobox
                    options={productOptions}
                    value={row.description}
                    placeholder="Description or pick from catalogue"
                    onChange={(v) => updateRow(row.key, { description: v })}
                    onSelect={(opt) => updateRow(row.key, { description: opt.label })}
                  />
                </div>
                <Input
                  className="col-span-4 sm:col-span-2"
                  type="number"
                  min="0"
                  step="0.1"
                  value={row.quantity}
                  onChange={(e) => updateRow(row.key, { quantity: Number(e.target.value) })}
                  aria-label="Quantity"
                />
                <Select
                  className="col-span-4 sm:col-span-2"
                  value={row.unit}
                  onChange={(e) => updateRow(row.key, { unit: e.target.value })}
                  aria-label="Unit"
                >
                  {quoteUnits.map((u) => <option key={u} value={u}>{u}</option>)}
                </Select>
                <Input
                  className="col-span-3 sm:col-span-2"
                  type="number"
                  min="0"
                  step="0.01"
                  value={row.unitPrice}
                  onChange={(e) => updateRow(row.key, { unitPrice: Number(e.target.value) })}
                  aria-label="Unit price"
                />
                <div className="col-span-1 flex items-center gap-0.5">
                  <button type="button" onClick={() => moveRow(row.key, -1)} disabled={i === 0} aria-label="Move up" className="disabled:opacity-30">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => moveRow(row.key, 1)} disabled={i === rows.length - 1} aria-label="Move down" className="disabled:opacity-30">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => removeRow(row.key)} aria-label="Remove row">
                    <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                </div>
                {/* CIS category (section 4) only matters for commercial work -- domestic quotes never show it. */}
                {sector === "COMMERCIAL" && (
                  <div className="col-span-12 flex items-center gap-2">
                    {row.kind === "DAY_RATE" && <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Day rate</span>}
                    <Label className="text-xs text-muted-foreground">CIS:</Label>
                    <Select
                      className="h-7 w-32 text-xs"
                      value={row.cisCategory}
                      onChange={(e) => updateRow(row.key, { cisCategory: e.target.value as CisCategory })}
                      aria-label="CIS category"
                    >
                      {cisCategories.map((c) => <option key={c} value={c}>{c === "LABOUR" ? "Labour" : "Materials"}</option>)}
                    </Select>
                  </div>
                )}
              </div>
            ))}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setRows((rs) => [...rs, newRow()])}>
            <Plus className="h-3.5 w-3.5" /> Add line
          </Button>
          {state?.errors?.lineItems && <p className="text-xs text-destructive">{state.errors.lineItems}</p>}

          {sector === "COMMERCIAL" && (
            <DayRateControls
              rows={rows}
              setRows={setRows}
              operatives={operatives}
              setOperatives={setOperatives}
              days={days}
              setDays={setDays}
              dayRatePerOperativeGbp={org.dayRatePerOperativeGbp}
              minMetresPerOperative={org.minMetresPerOperative}
              dismissedHint={dismissedHint}
              setDismissedHint={setDismissedHint}
            />
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="depositAmount">Deposit amount (£)</Label>
            <Input id="depositAmount" name="depositAmount" type="number" min="0" step="0.01" value={depositAmount} onChange={(e) => { setDepositAmount(Number(e.target.value)); setDepositTouched(true); }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="warrantyMonths">Warranty (months)</Label>
            <Input id="warrantyMonths" name="warrantyMonths" type="number" min="0" value={warrantyMonths} onChange={(e) => setWarrantyMonths(Number(e.target.value))} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="customerReference">Customer PO / order number</Label>
          <Input id="customerReference" name="customerReference" value={customerReference} onChange={(e) => setCustomerReference(e.target.value)} placeholder="Set by the customer on approval, or enter it here" />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="terms">Terms</Label>
          {pendingTermsSwap && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
              Switch terms to the {sectorLabels[pendingTermsSwap.sector]} default wording?
              <div className="mt-1 flex gap-3">
                <button
                  type="button"
                  className="font-medium underline"
                  onClick={() => {
                    setTerms(pendingTermsSwap.terms);
                    setTermsTouched(true);
                    setPendingTermsSwap(null);
                  }}
                >
                  Swap
                </button>
                <button type="button" className="font-medium underline" onClick={() => setPendingTermsSwap(null)}>
                  Keep current
                </button>
              </div>
            </div>
          )}
          <Textarea id="terms" name="terms" rows={3} value={terms} onChange={(e) => { setTerms(e.target.value); setTermsTouched(true); }} />
        </div>

        {state?.message && <p className={state.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{state.message}</p>}
        <SubmitButton label={mode === "create" ? "Create quote" : "Save changes"} />
      </form>

      <div className="lg:sticky lg:top-6 lg:self-start">
        <QuotePreview
          quoteNumber={quoteNumber ?? "Draft"}
          customerName={selectedCustomer?.name ?? ""}
          customerCompany={selectedCustomer?.company}
          scopeOfWorks={scopeOfWorks}
          lineItems={rows}
          subtotal={subtotal}
          vatApplied={totals.vatApplied}
          vatRatePercent={totals.vatRatePercent}
          vatAmount={totals.vatAmount}
          total={totals.total}
          depositAmount={depositAmount}
          terms={terms}
          warrantyMonths={warrantyMonths}
        />
      </div>
    </div>
  );
}
