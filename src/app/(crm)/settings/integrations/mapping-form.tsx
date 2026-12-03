"use client";

import { useFormState, useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { xeroSendModes, xeroSendModeLabels, xeroSendStatuses, xeroSendStatusLabels } from "@/validators/xero";
import type { XeroMappingOptions, XeroSettingsView } from "@/services/xero-settings.service";
import { saveXeroSettingsAction, type SaveXeroSettingsState } from "./actions";

function Submit() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save mapping"}</Button>;
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Phase 2B, section 2 -- dropdowns loaded live from the connected Xero organisation. */
export function XeroMappingForm({ settings, options, vatRegistered }: { settings: XeroSettingsView; options: XeroMappingOptions; vatRegistered: boolean }) {
  const [state, formAction] = useFormState<SaveXeroSettingsState, FormData>(saveXeroSettingsAction, null);
  const labour = settings.labourAccountCode ?? options.defaults.salesAccountCode ?? "";
  const materials = settings.materialsAccountCode ?? options.defaults.salesAccountCode ?? "";
  const noVat = settings.noVatTaxType ?? options.defaults.noVatTaxType ?? "";
  const vat = settings.vatTaxType ?? (vatRegistered ? options.defaults.vatTaxType ?? "" : "");

  const accountOptions = options.accounts.map((a) => (
    <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
  ));
  const rateOptions = options.taxRates.map((r) => (
    <option key={r.taxType} value={r.taxType}>{r.name}</option>
  ));

  return (
    <form action={formAction} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="labourAccountCode" label="Sales account for labour lines" hint="Lines marked Labour on the invoice.">
          <Select id="labourAccountCode" name="labourAccountCode" defaultValue={labour} required aria-describedby="labourAccountCode-hint">
            <option value="" disabled>Choose an account…</option>
            {accountOptions}
          </Select>
        </Field>
        <Field id="materialsAccountCode" label="Sales account for materials lines" hint="Lines marked Materials. Same account as labour is fine unless your accountant wants them split for CIS.">
          <Select id="materialsAccountCode" name="materialsAccountCode" defaultValue={materials} required aria-describedby="materialsAccountCode-hint">
            <option value="" disabled>Choose an account…</option>
            {accountOptions}
          </Select>
        </Field>
        <Field id="noVatTaxType" label="Tax rate while not VAT registered" hint="Usually Xero's “No VAT”.">
          <Select id="noVatTaxType" name="noVatTaxType" defaultValue={noVat} required aria-describedby="noVatTaxType-hint">
            <option value="" disabled>Choose a tax rate…</option>
            {rateOptions}
          </Select>
        </Field>
        <Field id="vatTaxType" label="Tax rate once VAT registered" hint={vatRegistered ? "Used for every VAT-registered invoice." : "Not used until you turn on VAT registration in Settings."}>
          <Select id="vatTaxType" name="vatTaxType" defaultValue={vat} required={vatRegistered} aria-describedby="vatTaxType-hint">
            <option value="">{vatRegistered ? "Choose a tax rate…" : "Not needed yet"}</option>
            {rateOptions}
          </Select>
        </Field>
        <Field id="reverseChargeTaxType" label="Tax rate for reverse-charge invoices" hint="Your choice -- normally Xero's domestic reverse charge rate. Only used on invoices you mark as reverse charge.">
          <Select id="reverseChargeTaxType" name="reverseChargeTaxType" defaultValue={settings.reverseChargeTaxType ?? ""} aria-describedby="reverseChargeTaxType-hint">
            <option value="">Not chosen</option>
            {options.reverseChargeRates.map((r) => <option key={r.taxType} value={r.taxType}>{r.name}</option>)}
          </Select>
        </Field>
        <Field id="brandingThemeId" label="Branding theme (optional)">
          <Select id="brandingThemeId" name="brandingThemeId" defaultValue={settings.brandingThemeId ?? ""}>
            <option value="">Xero's default</option>
            {options.brandingThemes.map((t) => <option key={t.brandingThemeId} value={t.brandingThemeId}>{t.name}</option>)}
          </Select>
        </Field>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Send to Xero as</legend>
        {xeroSendStatuses.map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm">
            <input type="radio" name="sendStatus" value={s} defaultChecked={settings.sendStatus === s} className="h-4 w-4 accent-[#3C2263]" />
            {xeroSendStatusLabels[s]}
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">When to send</legend>
        {xeroSendModes.map((m) => (
          <label key={m} className="flex items-center gap-2 text-sm">
            <input type="radio" name="sendMode" value={m} defaultChecked={settings.sendMode === m} className="h-4 w-4 accent-[#3C2263]" />
            {xeroSendModeLabels[m]}
          </label>
        ))}
      </fieldset>

      <div className="flex items-center gap-3">
        <Submit />
        {state && <p role="status" className={state.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{state.message}</p>}
      </div>
    </form>
  );
}
