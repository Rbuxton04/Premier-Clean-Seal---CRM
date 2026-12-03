"use client";

import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { sectorLabels, type Sector } from "@/lib/sector";
import { saveChaserSettingsAction, type SaveChaserSettingsState } from "./actions";
import type { ChaserStep } from "@/lib/chaser-math";

function SaveButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>;
}

const DEFAULT_STEP: ChaserStep = { offsetDays: 7, subject: "", body: "" };

/** Phase 2A, section 5 -- one card per sector. Off by default; the owner enables it and can edit the step list (day offset from the due date, plus that step's own email wording) freely. */
export function ChaserSettingsForm({ sector, enabled, steps }: { sector: Sector; enabled: boolean; steps: ChaserStep[] }) {
  const action = saveChaserSettingsAction.bind(null, sector);
  const [state, formAction] = useFormState<SaveChaserSettingsState, FormData>(action, null);
  const [rows, setRows] = useState<ChaserStep[]>(steps.length > 0 ? steps : [DEFAULT_STEP]);

  function updateRow(i: number, patch: Partial<ChaserStep>) {
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }
  function removeRow(i: number) {
    setRows((rs) => (rs.length > 1 ? rs.filter((_, idx) => idx !== i) : rs));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{sectorLabels[sector]} overdue reminders</CardTitle>
        <CardDescription>
          Off by default. Each step fires once, the day offset below counts from the invoice&apos;s
          due date (negative = a heads-up before it&apos;s due). Placeholders: {"{name} {invoiceNumber} {amount} {dueDate} {daysOverdue} {po} {bankDetails} {portalLink}"}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="stepsJson" value={JSON.stringify(rows)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="chasersEnabled" defaultChecked={enabled} className="h-4 w-4 rounded border-input accent-[#3C2263]" />
            Send automatic overdue reminders for {sectorLabels[sector].toLowerCase()} work
          </label>

          <div className="space-y-3">
            {rows.map((row, i) => (
              <div key={i} className="space-y-2 rounded-md border p-2">
                <div className="flex items-center gap-2">
                  <Label className="text-xs">Day offset from due date</Label>
                  <Input
                    type="number"
                    className="h-7 w-20 text-xs"
                    value={row.offsetDays}
                    onChange={(e) => updateRow(i, { offsetDays: Number(e.target.value) })}
                  />
                  <button type="button" onClick={() => removeRow(i)} aria-label="Remove step" className="ml-auto">
                    <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                </div>
                <Input
                  placeholder="Subject"
                  value={row.subject}
                  onChange={(e) => updateRow(i, { subject: e.target.value })}
                />
                <Textarea
                  rows={3}
                  placeholder="Body"
                  value={row.body}
                  onChange={(e) => updateRow(i, { body: e.target.value })}
                />
              </div>
            ))}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setRows((rs) => [...rs, { ...DEFAULT_STEP }])}>
            <Plus className="h-3.5 w-3.5" /> Add step
          </Button>

          <div className="flex items-center gap-3">
            <SaveButton />
            {state && <p className={state.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{state.message}</p>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
