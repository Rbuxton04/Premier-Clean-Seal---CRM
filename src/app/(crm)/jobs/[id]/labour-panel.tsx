"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LabourEditor, labourEditorRowsToInput, newLabourKey, type LabourEditorRow } from "@/components/labour-editor";
import type { JobLabourSummary } from "@/services/labour.service";
import { editLabourAction } from "./labour-actions";

function day(d: string) {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export function LabourPanel({
  jobId,
  summary,
  operatives,
  metres,
  bathrooms,
  canEdit,
}: {
  jobId: string;
  summary: JobLabourSummary;
  operatives: Array<{ id: string; name: string }>;
  metres: number | null;
  bathrooms: number;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const counted = summary.rows.filter((r) => r.hours > 0);
  const [rows, setRows] = useState<LabourEditorRow[]>(() => counted.map((r) => ({ key: newLabourKey(), userId: r.userId, date: r.date, hours: String(r.hours), source: r.source, note: r.note ?? undefined })));

  function save() {
    for (const r of rows) {
      if (!r.userId || !r.date || !(Number(r.hours) > 0)) { setMessage({ ok: false, text: "Every row needs an operative, a date and hours -- or remove it." }); return; }
    }
    startTransition(async () => {
      const res = await editLabourAction(jobId, labourEditorRowsToInput(rows));
      setMessage({ ok: res.ok, text: res.message });
      if (res.ok) { setEditing(false); router.refresh(); }
    });
  }

  if (editing) {
    return (
      <div className="space-y-3">
        <LabourEditor rows={rows} onChange={setRows} operatives={operatives} workingDayHours={summary.workingDayHours} metres={metres} bathrooms={bathrooms} />
        {message && !message.ok && <p className="text-sm text-destructive">{message.text}</p>}
        <div className="flex gap-2">
          <Button type="button" size="sm" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save labour"}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)} disabled={pending}>Cancel</Button>
        </div>
        <p className="text-xs text-muted-foreground">Changes are recorded in the audit log.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!summary.recorded ? (
        <p className="text-sm text-muted-foreground">Labour not recorded. This job is left out of man-day figures.</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div><dt className="text-xs text-muted-foreground">Man-days</dt><dd className="font-semibold">{summary.totals.manDays}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Hours</dt><dd className="font-semibold">{summary.totals.hours}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Metres / man-day</dt><dd className="font-semibold">{summary.totals.metresPerManDay ?? "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Bathrooms / man-day</dt><dd className="font-semibold">{summary.totals.bathroomsPerManDay ?? "—"}</dd></div>
          </dl>
          <ul className="divide-y rounded-md border text-sm">
            {counted.map((r) => (
              <li key={r.id} className="flex justify-between px-3 py-1.5">
                <span>{day(r.date)} · {r.userName}</span>
                <span className="text-muted-foreground">{r.hours}h</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {message?.ok && <p className="text-xs text-emerald-600">{message.text}</p>}
      {canEdit && (
        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
          {summary.recorded ? "Edit labour" : "Record labour"}
        </Button>
      )}
    </div>
  );
}
