"use client";

import { useFormState, useFormStatus } from "react-dom";
import { saveSectorDefaultsAction, type SaveSectorDefaultsState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { sectorLabels, sectorColours, type Sector } from "@/lib/sector";
import type { SectorDefaultsRecord } from "@/services/sector-defaults.service";

function SaveButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>;
}

export function SectorDefaultsForm({ sector, defaults }: { sector: Sector; defaults: SectorDefaultsRecord }) {
  const [state, formAction] = useFormState<SaveSectorDefaultsState, FormData>(saveSectorDefaultsAction, null);
  const colours = sectorColours[sector];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${colours.bgClass} ${colours.textClass} ${colours.darkClass}`}>
            {sectorLabels[sector]}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="space-y-4">
          <input type="hidden" name="sector" value={sector} />

          <div className="space-y-1.5">
            <Label htmlFor={`${sector}-quoteTerms`}>Quote terms prefill</Label>
            <Textarea
              id={`${sector}-quoteTerms`}
              name="quoteTerms"
              rows={3}
              defaultValue={defaults.quoteTerms ?? ""}
              placeholder="Leave blank for no prefill"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${sector}-depositPercent`}>Deposit (%)</Label>
              <Input
                id={`${sector}-depositPercent`}
                name="depositPercent"
                type="number"
                min={0}
                max={100}
                step="0.1"
                defaultValue={defaults.depositPercent ?? ""}
                placeholder="None"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${sector}-invoiceDueDays`}>Invoice due (days)</Label>
              <Input
                id={`${sector}-invoiceDueDays`}
                name="invoiceDueDays"
                type="number"
                min={0}
                max={120}
                required
                defaultValue={defaults.invoiceDueDays}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${sector}-warrantyMonths`}>Warranty (months)</Label>
              <Input
                id={`${sector}-warrantyMonths`}
                name="warrantyMonths"
                type="number"
                min={1}
                max={120}
                defaultValue={defaults.warrantyMonths ?? ""}
                placeholder="Org default"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${sector}-reminderMonths`}>Reminder (months)</Label>
              <Input
                id={`${sector}-reminderMonths`}
                name="reminderMonths"
                type="number"
                min={1}
                max={120}
                defaultValue={defaults.reminderMonths ?? ""}
                placeholder="Org default"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <input
              id={`${sector}-marketingRemindersEnabled`}
              name="marketingRemindersEnabled"
              type="checkbox"
              defaultChecked={defaults.marketingRemindersEnabled}
              className="h-4 w-4 rounded border-input accent-[#3C2263]"
            />
            <Label htmlFor={`${sector}-marketingRemindersEnabled`}>Schedule marketing reminders for this sector</Label>
          </div>

          <div className="flex items-center gap-3">
            <SaveButton />
            {state && (
              <p className={state.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"} role="status">
                {state.message}
              </p>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
