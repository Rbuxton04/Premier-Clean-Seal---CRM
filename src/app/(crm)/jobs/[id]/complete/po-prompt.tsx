"use client";

import { useFormState, useFormStatus } from "react-dom";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { updateJobAction, type JobFormState } from "../../actions";

function SaveButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save PO"}</Button>;
}

/** Phase 2A, section 3 -- the completion flow asks for the PO before finishing, when the customer requires one and it's still missing. Not a hard block (the job's own fields form already covers editing it) -- just a prompt that's easy to miss otherwise. */
export function PoPrompt({ jobId }: { jobId: string }) {
  const action = updateJobAction.bind(null, jobId);
  const [state, formAction] = useFormState<JobFormState, FormData>(action, null);

  return (
    <form action={formAction} className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-900/20">
      <Badge variant="warning">PO required — not received yet</Badge>
      <p className="text-xs text-amber-900 dark:text-amber-200">This customer needs a PO/order number before invoicing. Enter it now, or add it later on the job page.</p>
      <div className="flex items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="poNumber" className="text-xs">PO / order number</Label>
          <Input id="poNumber" name="poNumber" className="w-48" />
        </div>
        <SaveButton />
      </div>
      {state?.message && <p className={state.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{state.message}</p>}
    </form>
  );
}
