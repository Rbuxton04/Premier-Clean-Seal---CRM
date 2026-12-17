"use client";

import { useState, useTransition } from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { defaultOutreachTemplates, OUTREACH_PLACEHOLDERS, unknownPlaceholders, weeklyTargetKeys, weeklyTargetLabels, type OutreachTemplate, type WeeklyTargets } from "@/lib/outreach-templates";
import { saveOutreachSettingsAction } from "./actions";

type State = { callAfterDays: number; templates: OutreachTemplate[]; targets: WeeklyTargets };

export function OutreachSettingsForm({ initial }: { initial: State }) {
  const [pending, start] = useTransition();
  const [days, setDays] = useState(String(initial.callAfterDays));
  const [templates, setTemplates] = useState<OutreachTemplate[]>(initial.templates);
  const [targets, setTargets] = useState<Record<string, string>>(Object.fromEntries(weeklyTargetKeys.map((k) => [k, initial.targets[k] != null ? String(initial.targets[k]) : ""])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const setT = (i: number, patch: Partial<OutreachTemplate>) => setTemplates((ts) => ts.map((t, j) => (j === i ? { ...t, ...patch } : t)));

  const save = () => {
    setMsg(null);
    const tg = Object.fromEntries(weeklyTargetKeys.map((k) => [k, targets[k]?.trim() ? Number(targets[k]) : null]));
    if (Object.values(tg).some((v) => v != null && (!Number.isInteger(v) || v < 1))) return setMsg({ ok: false, text: "Targets must be whole numbers of 1 or more, or left blank." });
    start(async () => {
      const r = await saveOutreachSettingsAction({ callAfterDays: Number(days), templates, targets: tg });
      setMsg({ ok: r.ok, text: r.message });
    });
  };

  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">Email, then call</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <label htmlFor="callAfter" className="font-medium">Call after an email is sent</label>
          <div className="flex items-center gap-2">
            <Input id="callAfter" type="number" inputMode="numeric" min={1} max={10} value={days} onChange={(e) => setDays(e.target.value)} className="w-24" aria-describedby="callAfterHelp" />
            <span>working days</span>
          </div>
          <p id="callAfterHelp" className="text-xs text-muted-foreground">
            When you log an email to a prospect, a call reminder is set this many working days later -- skipping weekends, bank holidays and
            non-working days from Crew &amp; working days. Default 3.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Email templates</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="text-xs text-muted-foreground">
            Placeholders: {OUTREACH_PLACEHOLDERS.map((p) => <code key={p} className="mr-1 rounded bg-muted px-1">{`{${p}}`}</code>)}. A missing value reads
            naturally (&quot;Hi there,&quot;, &quot;your rooms&quot;).
          </p>
          {templates.map((t, i) => {
            const unknown = unknownPlaceholders(`${t.subject}\n${t.body}`);
            return (
              <fieldset key={t.key || i} className="space-y-2 rounded-lg border p-3">
                <legend className="sr-only">Template {i + 1}</legend>
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <label htmlFor={`tn${i}`} className="text-xs font-medium">Name</label>
                    <Input id={`tn${i}`} value={t.name} onChange={(e) => setT(i, { name: e.target.value })} maxLength={80} />
                  </div>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove template ${t.name || i + 1}`} onClick={() => setTemplates((ts) => ts.filter((_, j) => j !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div>
                  <label htmlFor={`ts${i}`} className="text-xs font-medium">Subject</label>
                  <Input id={`ts${i}`} value={t.subject} onChange={(e) => setT(i, { subject: e.target.value })} maxLength={200} />
                </div>
                <div>
                  <label htmlFor={`tb${i}`} className="text-xs font-medium">Text</label>
                  <Textarea id={`tb${i}`} value={t.body} onChange={(e) => setT(i, { body: e.target.value })} rows={8} maxLength={5000} />
                </div>
                {unknown.length > 0 && (
                  <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
                    Not a placeholder: {unknown.map((u) => `{${u}}`).join(", ")} -- it will appear exactly as typed. Check the spelling.
                  </p>
                )}
              </fieldset>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setTemplates((ts) => [...ts, { key: `new-${Date.now()}`, name: "New template", subject: "", body: "Hi {firstName},\n\n\n\nKind regards,\n{ownerName}" }])}>
              <Plus className="h-3.5 w-3.5" /> Add template
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setTemplates(defaultOutreachTemplates)}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset to the starter templates
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Weekly targets (optional)</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-xs text-muted-foreground">Shown against this week&apos;s numbers on the dashboard. Leave blank for no target.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {weeklyTargetKeys.map((k) => (
              <div key={k}>
                <label htmlFor={`tg-${k}`} className="text-xs font-medium">{weeklyTargetLabels[k]}</label>
                <Input id={`tg-${k}`} type="number" inputMode="numeric" min={1} value={targets[k]} onChange={(e) => setTargets((t) => ({ ...t, [k]: e.target.value }))} placeholder="--" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center gap-3">
        <Button type="button" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save outreach settings"}</Button>
        {msg && <p role="status" className={msg.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>{msg.text}</p>}
      </div>
    </div>
  );
}
