"use client";

import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { recordPaymentAction, type RecordPaymentState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { paymentMethods, paymentMethodLabels } from "@/validators/invoice-payment";

function SaveButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? "Recording…" : "Record payment"}</Button>;
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Part payments are allowed -- amount defaults to the full outstanding
 * balance (section 1.3) but is always editable down to a part amount.
 * cisApplies/cisExpected are undefined until Phase 2A section 4 wires the
 * CIS snapshot fields through; the CIS input only renders once they are.
 */
export function RecordPaymentForm({
  invoiceId,
  balance,
  cisApplies,
  cisExpected,
}: {
  invoiceId: string;
  balance: number;
  cisApplies?: boolean;
  cisExpected?: number;
}) {
  const action = recordPaymentAction.bind(null, invoiceId);
  const [state, formAction] = useFormState<RecordPaymentState, FormData>(action, null);
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        Record payment
      </Button>
    );
  }

  // When CIS applies, "amount received" defaults to the cash portion only
  // (balance minus the expected CIS deduction) -- together with the
  // pre-filled CIS field below, the two still add up to the full balance.
  const defaultAmount = cisApplies && cisExpected != null ? balance - cisExpected : balance;

  return (
    <form action={formAction} className="space-y-3 rounded-md border p-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="amount">Amount received (£)</Label>
          <Input id="amount" name="amount" type="number" min="0.01" step="0.01" defaultValue={defaultAmount > 0 ? defaultAmount.toFixed(2) : undefined} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="paidOn">Date</Label>
          <Input id="paidOn" name="paidOn" type="date" defaultValue={todayISO()} required />
        </div>
      </div>
      {cisApplies && (
        <div className="space-y-1.5">
          <Label htmlFor="cisDeducted">CIS deducted (£)</Label>
          <Input id="cisDeducted" name="cisDeducted" type="number" min="0" step="0.01" defaultValue={cisExpected?.toFixed(2) ?? "0"} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="method">Method</Label>
          <Select id="method" name="method" defaultValue="BANK_TRANSFER">
            {paymentMethods.map((m) => <option key={m} value={m}>{paymentMethodLabels[m]}</option>)}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="reference">Reference</Label>
          <Input id="reference" name="reference" placeholder="Optional" />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <SaveButton />
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
        {state && <p className={state.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"} role="status">{state.message}</p>}
      </div>
    </form>
  );
}
