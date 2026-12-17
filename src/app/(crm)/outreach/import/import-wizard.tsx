"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { AlertTriangle, CheckCircle2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { prospectTypeLabels, prospectTypes, type ProspectType } from "@/lib/outreach-rules";
import {
  IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, buildImportRows, defaultDecision, existingKindLabels, guessMapping, importFieldLabels, importFields, matchReasonLabels, parseCsv,
  type DuplicateMatch, type ImportDecision, type ImportField, type ImportMapping, type ImportRow,
} from "@/lib/prospect-import";
import type { ImportResult } from "@/services/prospect-import.service";
import { importProspectsAction, previewProspectImportAction } from "./actions";

type Step = "file" | "map" | "preview" | "done";

const decisionLabels: Record<ImportDecision, string> = { add: "Add anyway", merge: "Merge", skip: "Skip" };

function matchText(m: DuplicateMatch): string {
  const what = m.kind === "FILE" ? `Earlier row (line ${m.line}, "${m.name}")` : `${existingKindLabels[m.kind]} "${m.name}"`;
  return `${what} -- ${matchReasonLabels[m.reason]}`;
}

/** What "merge" will do for this row's best match, in words. */
function mergeMeaning(matches: DuplicateMatch[]): string {
  const best = matches[0];
  if (!best) return "";
  if (best.kind === "PROSPECT" || best.kind === "FILE") return "fills blanks on the existing prospect and adds the contact";
  if (best.kind === "HOTEL") return "creates a prospect linked to that hotel";
  return "creates a prospect linked to that customer";
}

export function ImportWizard() {
  const [step, setStep] = useState<Step>("file");
  const [fileName, setFileName] = useState("");
  const [table, setTable] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [fallbackType, setFallbackType] = useState<ProspectType>("HOTEL");
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [matches, setMatches] = useState<DuplicateMatch[][]>([]);
  const [decisions, setDecisions] = useState<ImportDecision[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const headers = useMemo(() => (table[0] ?? []).map((h, i) => (hasHeader ? h.trim() || `Column ${i + 1}` : `Column ${i + 1}`)), [table, hasHeader]);
  const width = useMemo(() => Math.max(0, ...table.map((r) => r.length)), [table]);
  const dataRows = hasHeader ? table.length - 1 : table.length;

  const onFile = async (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (file.size > IMPORT_MAX_BYTES) return setError("That file is over 2 MB. Split it into smaller files.");
    const text = await file.text();
    const t = parseCsv(text);
    if (t.length < 2) return setError("That file has no rows to import (it needs a header row and at least one prospect).");
    setFileName(file.name);
    setTable(t);
    setMapping(guessMapping(t[0]));
    setStep("map");
  };

  const toPreview = () => {
    if (!mapping) return;
    if (mapping.name == null) return setError("Choose which column holds the organisation's name.");
    setError(null);
    const built = buildImportRows(table, mapping, fallbackType, hasHeader);
    start(async () => {
      const r = await previewProspectImportAction(built);
      if (!r.ok) return setError(r.message);
      const ms = r.preview.map((p) => p.matches);
      setRows(built);
      setMatches(ms);
      setDecisions(built.map((row, i) => defaultDecision(row, ms[i])));
      setStep("preview");
    });
  };

  const doImport = () => {
    setError(null);
    start(async () => {
      const r = await importProspectsAction(rows, decisions, fileName);
      if (!r.ok) return setError(r.message);
      setResult(r.result);
      setStep("done");
    });
  };

  const counts = useMemo(() => {
    const c = { add: 0, merge: 0, skip: 0 };
    decisions.forEach((d) => c[d]++);
    return c;
  }, [decisions]);
  const dupCount = matches.filter((m) => m.length > 0).length;
  const errCount = rows.filter((r) => r.errors.length > 0).length;

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-md border border-destructive/40 p-2 text-sm text-destructive">{error}</p>}

      {step === "file" && (
        <Card className="max-w-xl">
          <CardHeader><CardTitle className="text-base">1. Choose the file</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <label htmlFor="csvfile" className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-4 text-center hover:bg-accent/40">
              <Upload className="h-5 w-5 text-brand-plum" aria-hidden />
              <span className="font-medium">Choose a CSV file</span>
              <span className="text-xs text-muted-foreground">Up to {IMPORT_MAX_ROWS.toLocaleString("en-GB")} rows, 2 MB</span>
            </label>
            <input id="csvfile" type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
          </CardContent>
        </Card>
      )}

      {step === "map" && mapping && (
        <Card className="max-w-3xl">
          <CardHeader><CardTitle className="text-base">2. Match the columns -- {fileName}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-xs text-muted-foreground">
              {dataRows.toLocaleString("en-GB")} row{dataRows === 1 ? "" : "s"}{dataRows > IMPORT_MAX_ROWS ? ` -- only the first ${IMPORT_MAX_ROWS.toLocaleString("en-GB")} will be imported` : ""}. We&apos;ve guessed from the
              headings; change anything that&apos;s wrong.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} /> First row is headings</label>
              <label className="flex items-center gap-2">
                <span>Type, when the file doesn&apos;t say</span>
                <Select value={fallbackType} onChange={(e) => setFallbackType(e.target.value as ProspectType)} className="w-auto">
                  {prospectTypes.map((t) => <option key={t} value={t}>{prospectTypeLabels[t]}</option>)}
                </Select>
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {importFields.map((f: ImportField) => {
                const idx = mapping[f];
                const sample = idx != null ? table.slice(hasHeader ? 1 : 0, hasHeader ? 4 : 3).map((r) => r[idx]).filter(Boolean).join(" · ") : "";
                return (
                  <div key={f}>
                    <label htmlFor={`map-${f}`} className="text-xs font-medium">{importFieldLabels[f]}{f === "name" && <span className="text-destructive"> *</span>}</label>
                    <Select id={`map-${f}`} value={idx == null ? "" : String(idx)} onChange={(e) => setMapping({ ...mapping, [f]: e.target.value === "" ? null : Number(e.target.value) })}>
                      <option value="">-- not imported --</option>
                      {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{headers[i] ?? `Column ${i + 1}`}</option>)}
                    </Select>
                    {sample && <p className="mt-0.5 truncate text-xs text-muted-foreground">e.g. {sample}</p>}
                  </div>
                );
              })}
            </div>
            <div className="flex gap-2">
              <Button type="button" onClick={toPreview} disabled={pending}>{pending ? "Checking for duplicates…" : "Preview"}</Button>
              <Button type="button" variant="ghost" onClick={() => { setStep("file"); setTable([]); }}>Choose another file</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === "preview" && (
        <div className="space-y-3">
          <p className="text-sm">
            <strong>{rows.length}</strong> rows · <strong>{dupCount}</strong> possible duplicate{dupCount === 1 ? "" : "s"} · <strong>{errCount}</strong> can&apos;t be imported. Will add <strong>{counts.add}</strong>, merge <strong>{counts.merge}</strong>, skip <strong>{counts.skip}</strong>.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setDecisions(rows.map((r, i) => (r.errors.length ? "skip" : matches[i].length ? "skip" : "add")))}>Skip every duplicate</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setDecisions(rows.map((r, i) => defaultDecision(r, matches[i])))}>Merge every duplicate</Button>
          </div>
          <ul className="space-y-2">
            {rows.map((r, i) => {
              const ms = matches[i] ?? [];
              const d = decisions[i];
              return (
                <li key={r.line} className={cn("rounded-lg border p-3 text-sm", r.errors.length ? "border-destructive/40 bg-destructive/5" : ms.length ? "border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30" : "")}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">
                        <span className="mr-2 text-xs text-muted-foreground">Line {r.line}</span>
                        {r.name || <em className="text-muted-foreground">no name</em>}
                        <span className="ml-2 text-xs text-muted-foreground">{prospectTypeLabels[r.type]}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[r.town, r.postcode, r.rooms != null ? `${r.rooms} rooms` : null].filter(Boolean).join(" · ") || "No location"}
                        {r.contact && <> · {r.contact.name}{r.contact.email ? ` (${r.contact.email})` : ""}</>}
                      </p>
                    </div>
                    {r.errors.length === 0 && (
                      <fieldset className="flex gap-1" aria-label={`Line ${r.line}: what to do`}>
                        {(ms.length ? (["skip", "merge", "add"] as const) : (["add", "skip"] as const)).map((opt) => (
                          <label key={opt} className={cn("inline-flex min-h-9 cursor-pointer items-center rounded-md border px-2.5 text-xs font-medium", d === opt ? "border-brand-plum bg-brand-plum text-white" : "hover:bg-accent")}>
                            <input type="radio" name={`d-${r.line}`} value={opt} checked={d === opt} onChange={() => setDecisions((ds) => ds.map((x, j) => (j === i ? opt : x)))} className="sr-only" />
                            {opt === "add" && !ms.length ? "Add" : decisionLabels[opt]}
                          </label>
                        ))}
                      </fieldset>
                    )}
                  </div>
                  {r.errors.map((e) => <p key={e} className="mt-1 flex items-center gap-1 text-xs text-destructive"><AlertTriangle className="h-3 w-3" aria-hidden /> {e} -- skipped</p>)}
                  {r.warnings.map((w) => <p key={w} className="mt-1 text-xs text-amber-700 dark:text-amber-400">{w}</p>)}
                  {ms.length > 0 && (
                    <div className="mt-1 text-xs">
                      <p className="font-medium">Looks like:</p>
                      <ul className="ml-4 list-disc">{ms.map((m) => <li key={m.kind === "FILE" ? `f${m.line}${m.reason}` : `${m.kind}${m.id}${m.reason}`}>{matchText(m)}</li>)}</ul>
                      {d === "merge" && <p className="mt-0.5 text-muted-foreground">Merge {mergeMeaning(ms)}.</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="sticky bottom-0 flex flex-wrap gap-2 border-t bg-background/95 py-3 backdrop-blur">
            <Button type="button" onClick={doImport} disabled={pending || counts.add + counts.merge === 0}>{pending ? "Importing…" : `Import ${counts.add + counts.merge} row${counts.add + counts.merge === 1 ? "" : "s"}`}</Button>
            <Button type="button" variant="ghost" onClick={() => setStep("map")} disabled={pending}>Back to columns</Button>
          </div>
        </div>
      )}

      {step === "done" && result && (
        <Card className="max-w-xl">
          <CardContent className="space-y-2 pt-6 text-sm">
            <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden /> Import finished</p>
            <ul className="ml-6 list-disc">
              <li>{result.added} new prospect{result.added === 1 ? "" : "s"} in To contact</li>
              {result.linked > 0 && <li>{result.linked} new prospect{result.linked === 1 ? "" : "s"} linked to an existing hotel or customer</li>}
              <li>{result.merged} merged into existing prospects</li>
              <li>{result.skipped} skipped</li>
            </ul>
            <Button asChild><Link href="/outreach">Go to the outreach board</Link></Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
