"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createCustomerAction, updateCustomerAction, type FormState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Defaults = {
  name?: string; company?: string; phone?: string; email?: string;
  notes?: string; marketingEmail?: boolean; marketingSms?: boolean; sector?: "DOMESTIC" | "COMMERCIAL";
  poRequired?: boolean; cisContractor?: boolean;
  paymentTermsDays?: number | null; paymentTermsEndOfMonth?: boolean; doNotChase?: boolean;
};

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending}>{pending ? "Saving…" : label}</Button>;
}

export function CustomerForm({ mode, id, defaults = {} }: { mode: "create" | "edit"; id?: string; defaults?: Defaults }) {
  const action = mode === "create" ? createCustomerAction : updateCustomerAction.bind(null, id!);
  const [state, formAction] = useFormState<FormState, FormData>(action, null);

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="name">Name *</Label>
          <Input id="name" name="name" defaultValue={defaults.name} />
          {state?.errors?.name && <p className="text-xs text-destructive">{state.errors.name}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="company">Company</Label>
          <Input id="company" name="company" defaultValue={defaults.company} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="phone">Phone</Label>
          <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={defaults.phone} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" defaultValue={defaults.email} />
          {state?.errors?.email && <p className="text-xs text-destructive">{state.errors.email}</p>}
        </div>
      </div>
      {mode === "create" && (
        <div className="space-y-1.5">
          <Label>Sector</Label>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-1.5">
              <input type="radio" name="sector" value="DOMESTIC" defaultChecked={defaults.sector !== "COMMERCIAL"} className="accent-[#3C2263]" />
              Domestic
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="sector" value="COMMERCIAL" defaultChecked={defaults.sector === "COMMERCIAL"} className="accent-[#3C2263]" />
              Commercial
            </label>
          </div>
          <p className="text-xs text-muted-foreground">The default for new quotes/jobs on this customer -- each can still be changed on its own.</p>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="notes">Notes</Label>
        <Textarea id="notes" name="notes" defaultValue={defaults.notes} placeholder="Anything useful to remember about this customer…" />
      </div>
      <div className="flex flex-wrap gap-6">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="marketingEmail" defaultChecked={defaults.marketingEmail} className="h-4 w-4 rounded border-input accent-[#3C2263]" />
          Consent to marketing emails
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="marketingSms" defaultChecked={defaults.marketingSms} className="h-4 w-4 rounded border-input accent-[#3C2263]" />
          Consent to marketing SMS
        </label>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="poRequired" defaultChecked={defaults.poRequired} className="h-4 w-4 rounded border-input accent-[#3C2263]" />
          Requires a PO/order number before invoicing
        </label>
        <p className="text-xs text-muted-foreground">Mainly relevant for commercial customers -- warns on the job page and before sending an invoice if no PO has been recorded.</p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="cisContractor" defaultChecked={defaults.cisContractor} className="h-4 w-4 rounded border-input accent-[#3C2263]" />
          This customer deducts CIS from payments to us
        </label>
        <p className="text-xs text-muted-foreground">Commercial customers only -- shows the CIS breakdown on their invoices and emails.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="paymentTermsDays">Payment terms (days)</Label>
          <Input id="paymentTermsDays" name="paymentTermsDays" type="number" min="0" max="365" defaultValue={defaults.paymentTermsDays ?? ""} placeholder="Sector default" />
        </div>
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" name="paymentTermsEndOfMonth" defaultChecked={defaults.paymentTermsEndOfMonth} className="h-4 w-4 rounded border-input accent-[#3C2263]" />
          Count from the end of the month (e.g. "30 days end of month")
        </label>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="doNotChase" defaultChecked={defaults.doNotChase} className="h-4 w-4 rounded border-input accent-[#3C2263]" />
        Never send this customer automatic overdue reminders
      </label>
      <div className="flex items-center gap-3">
        <Submit label={mode === "create" ? "Create customer" : "Save changes"} />
        {state && <p className={state.ok ? "text-sm text-emerald-600" : "text-sm text-destructive"}>{state.message}</p>}
      </div>
    </form>
  );
}
