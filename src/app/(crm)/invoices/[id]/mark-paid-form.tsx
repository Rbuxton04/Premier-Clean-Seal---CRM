"use client";

import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { markInvoicePaidAction, type MarkPaidState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { paymentMethods, paymentMethodLabels } from "@/validators/invoice-payment";

function SaveButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "Marking…" : "Confirm"}</Button>;
}

/** For tidying up invoices that were paid before payment recording existed -- records one payment for the full outstanding balance on a chosen date. */
export function MarkPaidForm({ invoiceId, balance }: { invoiceId: string; balance: number }) {
  const action = markInvoicePaidAction.bind(null, invoiceId);
  const [state, formAction] = useFormState<MarkPaidState, FormData>(action, null);
  const [open, setOpen] = useState(false);

  if (balance <= 0) return null;

  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        Mark as paid
      </Button>
    );
  }

  return (
    <form action={formAction} className="space-y-3 rounded-md border p-3">
      <p className="text-xs text-muted-foreground">Records one payment for the full outstanding balance.</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="mp-paidOn">Paid on</Label>
          <Input id="mp-paidOn" name="paidOn" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mp-method">Method</Label>
          <Select id="mp-method" name="method" defaultValue="BANK_TRANSFER">
            {paymentMethods.map((m) => <option key={m} value={m}>{paymentMethodLabels[m]}</option>)}
          </Select>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <SaveButton />
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        {state && <p className={state.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"} role="status">{state.message}</p>}
      </div>
    </form>
  );
}
