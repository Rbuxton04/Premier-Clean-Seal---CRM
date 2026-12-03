"use client";

import { useEffect, useRef } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { absenceKinds, absenceKindLabels } from "@/validators/crew";
import { createAbsenceAction, type AbsenceFormState } from "./actions";

function Submit() {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending} className="min-h-10">{pending ? "Saving…" : "Add"}</Button>;
}

/** Managers pick anyone and any kind; an operative can only add their own holiday. */
export function AbsenceForm({ manager, operatives, selfId }: { manager: boolean; operatives: Array<{ id: string; name: string }>; selfId: string }) {
  const [state, formAction] = useFormState<AbsenceFormState, FormData>(createAbsenceAction, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} action={formAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
      {manager ? (
        <div className="space-y-1.5 lg:col-span-2">
          <Label htmlFor="absence-user">Who</Label>
          <Select id="absence-user" name="userId" defaultValue={selfId} required>
            {operatives.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </div>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor="absence-start">First day</Label>
        <Input id="absence-start" name="startDate" type="date" required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="absence-end">Last day</Label>
        <Input id="absence-end" name="endDate" type="date" />
      </div>
      {manager ? (
        <div className="space-y-1.5">
          <Label htmlFor="absence-kind">Kind</Label>
          <Select id="absence-kind" name="kind" defaultValue="HOLIDAY">
            {absenceKinds.map((k) => <option key={k} value={k}>{absenceKindLabels[k]}</option>)}
          </Select>
        </div>
      ) : null}
      <div className="space-y-1.5 sm:col-span-2 lg:col-span-5">
        <Label htmlFor="absence-note">Note (optional)</Label>
        <Input id="absence-note" name="note" maxLength={200} aria-describedby="absence-note-hint" />
        <p id="absence-note-hint" className="text-xs text-muted-foreground">Don&apos;t record medical details.</p>
      </div>
      <div className="flex items-center gap-3 lg:pb-5">
        <Submit />
      </div>
      {state && <p role="status" className={`sm:col-span-2 lg:col-span-6 text-sm ${state.ok ? "text-emerald-600" : "text-destructive"}`}>{state.message}</p>}
    </form>
  );
}
