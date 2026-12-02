"use client";

import { useFormState, useFormStatus } from "react-dom";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { updateInvoicePoNumberAction, type UpdatePoState } from "./actions";

function SaveButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>;
}

/** Phase 2A, section 3 -- editable independently of the job it defaulted from. */
export function PoNumberField({ invoiceId, poNumber }: { invoiceId: string; poNumber: string | null }) {
  const action = updateInvoicePoNumberAction.bind(null, invoiceId);
  const [state, formAction] = useFormState<UpdatePoState, FormData>(action, null);

  return (
    <form action={formAction} className="flex items-center gap-2">
      <Input name="poNumber" defaultValue={poNumber ?? ""} placeholder="No PO recorded" className="h-8 w-48 text-sm" />
      <SaveButton />
      {state && !state.ok && <p className="text-xs text-destructive">{state.message}</p>}
    </form>
  );
}
