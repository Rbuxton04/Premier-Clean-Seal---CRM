"use client";

import { useFormState, useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { chooseXeroTenantAction, type ChooseTenantState } from "./actions";

function Submit() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? "Connecting…" : "Use this organisation"}</Button>;
}

/** Shown when Xero authorised more than one organisation -- the Admin picks the one this CRM sends invoices to. */
export function ChooseTenantForm({ tenants }: { tenants: Array<{ tenantId: string; tenantName: string | null }> }) {
  const [state, formAction] = useFormState<ChooseTenantState, FormData>(chooseXeroTenantAction, null);
  return (
    <form action={formAction} className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Which Xero organisation should the CRM use?</legend>
        {tenants.map((t, i) => (
          <label key={t.tenantId} className="flex items-center gap-2 text-sm">
            <input type="radio" name="tenantId" value={t.tenantId} defaultChecked={i === 0} className="h-4 w-4 accent-[#3C2263]" />
            {t.tenantName ?? t.tenantId}
          </label>
        ))}
      </fieldset>
      <Submit />
      {state && <p role="status" className={state.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{state.message}</p>}
    </form>
  );
}
