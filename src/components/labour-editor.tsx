"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { labourTotals, manDays } from "@/lib/labour-math";

// Phase 3, section 3 -- "Who worked and for how long", shared by the
// completion step and Edit labour on a completed job. Totals are live from
// the pure labour-math module the server uses too.

export type LabourEditorRow = { key: string; userId: string; date: string; hours: string; source?: "PLANNED" | "MY_DAY" | "MANUAL"; note?: string };

const sourceLabels: Record<string, string> = { PLANNED: "From booking", MY_DAY: "From My day", MANUAL: "Entered" };

let seq = 0;
export function newLabourKey(): string {
  seq += 1;
  return `lr-${Date.now()}-${seq}`;
}

export function LabourEditor({
  rows,
  onChange,
  operatives,
  workingDayHours,
  metres,
  bathrooms,
}: {
  rows: LabourEditorRow[];
  onChange: (rows: LabourEditorRow[]) => void;
  operatives: Array<{ id: string; name: string }>;
  workingDayHours: number;
  metres: number | null;
  bathrooms: number;
}) {
  const valid = rows.filter((r) => r.userId && r.date && Number(r.hours) > 0).map((r) => ({ userId: r.userId, date: r.date, hours: Number(r.hours) }));
  const totals = labourTotals(valid, workingDayHours, { metres, bathrooms });

  function update(key: string, patch: Partial<LabourEditorRow>) {
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch, source: "hours" in patch || "userId" in patch || "date" in patch ? "MANUAL" : r.source } : r)));
  }

  return (
    <div className="space-y-3">
      {rows.length === 0 && <p className="text-sm text-muted-foreground">No labour rows yet. Add who worked, the day, and their hours.</p>}
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-md border p-2 sm:grid-cols-[1.4fr_1fr_6rem_auto]">
            <div className="col-span-2 space-y-1 sm:col-span-1">
              <label className="sr-only" htmlFor={`lab-user-${r.key}`}>Operative (row {i + 1})</label>
              <Select id={`lab-user-${r.key}`} value={r.userId} onChange={(e) => update(r.key, { userId: e.target.value })}>
                <option value="">Choose operative…</option>
                {operatives.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                {r.userId && !operatives.some((o) => o.id === r.userId) && <option value={r.userId}>Former operative</option>}
              </Select>
              {r.source && <p className="text-[10px] text-muted-foreground">{sourceLabels[r.source]}</p>}
            </div>
            <div>
              <label className="sr-only" htmlFor={`lab-date-${r.key}`}>Date (row {i + 1})</label>
              <Input id={`lab-date-${r.key}`} type="date" value={r.date} onChange={(e) => update(r.key, { date: e.target.value })} />
            </div>
            <div className="flex items-center gap-1">
              <label className="sr-only" htmlFor={`lab-hours-${r.key}`}>Hours (row {i + 1})</label>
              <Input id={`lab-hours-${r.key}`} type="number" inputMode="decimal" min="0.25" max="24" step="0.25" value={r.hours} onChange={(e) => update(r.key, { hours: e.target.value })} className="w-20" />
              <span className="text-xs text-muted-foreground">h</span>
            </div>
            <button
              type="button"
              onClick={() => onChange(rows.filter((x) => x.key !== r.key))}
              className="row-start-2 justify-self-end rounded p-2 text-muted-foreground hover:text-destructive sm:row-start-auto"
              aria-label={`Remove labour row ${i + 1}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...rows, { key: newLabourKey(), userId: "", date: rows[rows.length - 1]?.date ?? new Date().toISOString().slice(0, 10), hours: String(workingDayHours), source: "MANUAL" }])}
      >
        <Plus className="h-3.5 w-3.5" /> Add a row
      </Button>
      <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted/40 p-3 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted-foreground">Man-days</dt><dd className="font-semibold">{totals.manDays}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Hours</dt><dd className="font-semibold">{totals.hours}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Metres / man-day</dt><dd className="font-semibold">{totals.metresPerManDay ?? "—"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Bathrooms / man-day</dt><dd className="font-semibold">{totals.bathroomsPerManDay ?? "—"}</dd></div>
      </dl>
      <p className="text-xs text-muted-foreground">
        One man-day = {workingDayHours} hours (Settings → Crew &amp; working days), so {workingDayHours / 2}h = {manDays(workingDayHours / 2, workingDayHours)} man-days.
        {bathrooms > 0 ? ` Bathrooms = ${bathrooms} room visit${bathrooms === 1 ? "" : "s"} on this job.` : ""}
      </p>
    </div>
  );
}

export function labourEditorRowsToInput(rows: LabourEditorRow[]): Array<{ userId: string; date: string; hours: number; source?: "PLANNED" | "MY_DAY" | "MANUAL"; note?: string }> {
  return rows.map((r) => ({ userId: r.userId, date: r.date, hours: Number(r.hours), source: r.source, note: r.note || undefined }));
}
