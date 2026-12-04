"use client";

import { useFormState, useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { weekdayLabels } from "@/validators/crew";
import { saveCrewSettingsAction, type SaveCrewSettingsState } from "./actions";

function SaveButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>;
}

export function CrewSettingsForm({ defaults }: { defaults: { workingWeekdays: number[]; workingDayHours: number; countBankHolidays: boolean; planMetresPerManDay: number | null; planBathroomsPerManDay: number | null } }) {
  const [state, formAction] = useFormState<SaveCrewSettingsState, FormData>(saveCrewSettingsAction, null);
  return (
    <form action={formAction} className="max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle>Crew &amp; working days</CardTitle>
          <CardDescription>Used for scheduling warnings, available operative-days and utilisation.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Working days</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <label key={d} className="flex items-center gap-1.5 text-sm">
                  <Checkbox name="workingWeekdays" value={String(d)} defaultChecked={defaults.workingWeekdays.includes(d)} />
                  {weekdayLabels[d]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="max-w-xs space-y-1.5">
            <Label htmlFor="workingDayHours">Hours that count as one man-day</Label>
            <Input id="workingDayHours" name="workingDayHours" type="number" min={1} max={24} step={0.25} defaultValue={defaults.workingDayHours} required />
            <p className="text-xs text-muted-foreground">An editable assumption: man-days = hours worked ÷ this figure.</p>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox name="countBankHolidays" defaultChecked={defaults.countBankHolidays} className="mt-0.5" />
            <span>
              Count UK bank holidays as non-working
              <span className="block text-xs text-muted-foreground">England &amp; Wales, from GOV.UK&apos;s official list.</span>
            </span>
          </label>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Planning reference lines (optional)</legend>
            <p className="text-xs text-muted-foreground">Shown next to the actual productivity on the dashboard and Insights. Leave blank for none.</p>
            <div className="flex flex-wrap gap-4">
              <div className="w-48 space-y-1.5">
                <Label htmlFor="planMetresPerManDay">Metres per man-day</Label>
                <Input id="planMetresPerManDay" name="planMetresPerManDay" type="number" min={0} step={0.5} defaultValue={defaults.planMetresPerManDay ?? ""} />
              </div>
              <div className="w-48 space-y-1.5">
                <Label htmlFor="planBathroomsPerManDay">Bathrooms per man-day</Label>
                <Input id="planBathroomsPerManDay" name="planBathroomsPerManDay" type="number" min={0} step={0.1} defaultValue={defaults.planBathroomsPerManDay ?? ""} />
              </div>
            </div>
          </fieldset>
          <div className="flex items-center gap-3">
            <SaveButton />
            {state && <span role="status" className={state.ok ? "text-sm text-emerald-600" : "text-sm text-destructive"}>{state.message}</span>}
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
