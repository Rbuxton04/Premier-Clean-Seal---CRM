"use client";

import { useFormState, useFormStatus } from "react-dom";
import { saveInvoicingSettingsAction, type SaveInvoicingSettingsState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Props = { defaults: { dayRatePerOperativeGbp: number | null; minMetresPerOperative: number } };

function SaveButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>;
}

export function InvoicingSettingsForm({ defaults }: Props) {
  const [state, formAction] = useFormState<SaveInvoicingSettingsState, FormData>(saveInvoicingSettingsAction, null);

  return (
    <form action={formAction} className="space-y-6 max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle>Day rate</CardTitle>
          <CardDescription>
            Your own price, not seeded -- leave blank until you set it. Below the metres-per-operative
            rule, the quote builder suggests a day rate instead of a per-metre price.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="dayRatePerOperativeGbp">Day rate per operative (£)</Label>
            <Input
              id="dayRatePerOperativeGbp"
              name="dayRatePerOperativeGbp"
              type="number"
              min="0.01"
              step="0.01"
              defaultValue={defaults.dayRatePerOperativeGbp ?? ""}
              placeholder="Not set"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="minMetresPerOperative">Minimum metres per operative</Label>
            <Input id="minMetresPerOperative" name="minMetresPerOperative" type="number" min={1} max={1000} defaultValue={defaults.minMetresPerOperative} />
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center gap-4">
        <SaveButton />
        {state && (
          <p className={state.ok ? "text-sm text-emerald-600" : "text-sm text-destructive"} role="status">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
