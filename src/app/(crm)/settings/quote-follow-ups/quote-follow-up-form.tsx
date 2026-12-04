"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { sectorLabels, type Sector } from "@/lib/sector";
import { QUOTE_FOLLOW_UP_PLACEHOLDERS, type QuoteFollowUpStep } from "@/lib/quote-follow-up-math";
import { saveQuoteFollowUpStepsAction } from "./actions";

// Phase 4A, section 4 -- one card per sector: step 1 is an internal call
// reminder; steps 2 and 3 email the customer and are off until switched on.

export function QuoteFollowUpForm({ sector, steps }: { sector: Sector; steps: QuoteFollowUpStep[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rows, setRows] = useState(steps);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const update = (step: number, patch: Partial<QuoteFollowUpStep>) => setRows((rs) => rs.map((r) => (r.step === step ? { ...r, ...patch } : r)));
  const id = (step: number, f: string) => `qfu-${sector}-${step}-${f}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{sectorLabels[sector]} quotes</CardTitle>
        <CardDescription>
          Counted in working days after the quote was first sent. Each step runs once, at most one a day per quote, and everything stops when the quote is approved,
          lost, expired or deleted, the enquiry is rejected, or someone snoozes the quote. Emails also stop if the customer has no email address or has unsubscribed.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setMsg(null);
            start(async () => {
              const r = await saveQuoteFollowUpStepsAction(sector, rows);
              setMsg({ ok: r.ok, text: r.message });
              if (r.ok) router.refresh();
            });
          }}
        >
          {rows.map((r) => (
            <fieldset key={r.step} className={`space-y-2 rounded-md border p-3 ${r.enabled ? "" : "bg-muted/30"}`}>
              <legend className="px-1 text-sm font-medium">
                {r.kind === "CALL" ? <Phone className="mr-1 inline h-3.5 w-3.5" aria-hidden /> : <Mail className="mr-1 inline h-3.5 w-3.5" aria-hidden />}
                Step {r.step}: {r.kind === "CALL" ? "call reminder for whoever sent the quote" : r.step === 3 ? "final email to the customer" : "email to the customer"}
              </legend>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={r.enabled} onChange={(e) => update(r.step, { enabled: e.target.checked })} className="h-4 w-4 rounded border-input accent-[#3C2263]" />
                  {r.kind === "CALL" ? "Add a call reminder to Follow-ups" : "Send this email automatically"}
                </label>
                <span className="flex items-center gap-2 text-sm">
                  <label htmlFor={id(r.step, "offset")}>After</label>
                  <Input id={id(r.step, "offset")} type="number" inputMode="numeric" min={1} max={60} value={r.offsetDays} onChange={(e) => update(r.step, { offsetDays: Number(e.target.value) })} className="h-8 w-20" />
                  working days
                </span>
              </div>
              {r.kind === "CALL" ? (
                <p className="text-xs text-muted-foreground">Title: &quot;Call &lt;customer&gt; about quote &lt;number&gt; (&lt;total&gt;) — viewed n days ago / not opened yet&quot;. Never contacts the customer by itself.</p>
              ) : (
                <>
                  <div>
                    <label className="text-xs font-medium" htmlFor={id(r.step, "subject")}>Subject</label>
                    <Input id={id(r.step, "subject")} value={r.subject} onChange={(e) => update(r.step, { subject: e.target.value })} maxLength={200} />
                  </div>
                  <div>
                    <label className="text-xs font-medium" htmlFor={id(r.step, "body")}>Message</label>
                    <Textarea id={id(r.step, "body")} rows={7} value={r.body} onChange={(e) => update(r.step, { body: e.target.value })} maxLength={4000} />
                  </div>
                </>
              )}
            </fieldset>
          ))}
          <p className="text-xs text-muted-foreground">
            Placeholders: {QUOTE_FOLLOW_UP_PLACEHOLDERS.map((p) => `{${p}}`).join(" ")}. An unsubscribe link is added to every email.
          </p>
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
            {msg && <p role="status" className={msg.ok ? "text-xs text-emerald-700 dark:text-emerald-400" : "text-xs text-destructive"}>{msg.text}</p>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
