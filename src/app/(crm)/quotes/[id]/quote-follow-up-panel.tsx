"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellOff, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { quoteLostReasonLabels, quoteLostReasons, type QuoteLostReason } from "@/lib/quote-follow-up-math";
import { markQuoteLostAction, sendQuoteFollowUpNowAction, snoozeQuoteFollowUpsAction } from "../actions";

// Phase 4A, section 4 -- the quote page's follow-up controls: snooze,
// "Send follow-up now" (always previewed first), and Mark as lost (a reason
// is required).

type Msg = { ok: boolean; text: string } | null;

function Status({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <p role="status" className={msg.ok ? "text-xs text-emerald-700 dark:text-emerald-400" : "text-xs text-destructive"}>{msg.text}</p>;
}

export type ManualPreview =
  | { step: number; kind: "CALL"; enabled: boolean; callTitle: string }
  | { step: number; kind: "EMAIL"; enabled: boolean; to: string; subject: string; body: string };

export function SnoozeFollowUps({ quoteId, snoozedUntil, today }: { quoteId: string; snoozedUntil: string | null; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState(snoozedUntil ?? "");
  const [msg, setMsg] = useState<Msg>(null);
  const run = (until: string | null) => {
    setMsg(null);
    start(async () => {
      const r = await snoozeQuoteFollowUpsAction(quoteId, { until });
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) router.refresh();
    });
  };
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className="text-xs font-medium" htmlFor="qf-snooze">Snooze follow-ups until</label>
          <Input id="qf-snooze" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
        </div>
        <Button type="button" size="sm" variant="outline" disabled={pending || !date || date === snoozedUntil} onClick={() => run(date)}>
          <BellOff className="h-3.5 w-3.5" /> Snooze follow-ups
        </Button>
        {snoozedUntil && (
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { setDate(""); run(null); }}>Clear snooze</Button>
        )}
      </div>
      <Status msg={msg} />
    </div>
  );
}

export function SendFollowUpNow({ quoteId, preview, emailConfigured }: { quoteId: string; preview: ManualPreview; emailConfigured: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const label = preview.kind === "CALL" ? "Add call reminder now" : "Send follow-up now";
  return (
    <div className="space-y-2">
      {!open ? (
        <Button type="button" size="sm" onClick={() => { setMsg(null); setOpen(true); }}>
          <Send className="h-3.5 w-3.5" /> {label}
        </Button>
      ) : (
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Preview -- step {preview.step}{preview.enabled ? "" : " (switched off in Settings, but you can still send it for this quote)"}
          </p>
          {preview.kind === "CALL" ? (
            <p>Adds this to Follow-ups, due today: <strong>{preview.callTitle}</strong></p>
          ) : (
            <>
              <p><span className="text-muted-foreground">To:</span> {preview.to}</p>
              <p><span className="text-muted-foreground">Subject:</span> {preview.subject}</p>
              <pre className="whitespace-pre-wrap rounded-md border bg-background p-2 font-sans text-sm">{preview.body}</pre>
              <p className="text-xs text-muted-foreground">An unsubscribe link is added at the bottom.</p>
              {!emailConfigured && <p className="text-xs text-destructive">Email isn&apos;t set up yet (RESEND_API_KEY), so this can&apos;t send.</p>}
            </>
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={pending || (preview.kind === "EMAIL" && !emailConfigured)}
              onClick={() =>
                start(async () => {
                  const r = await sendQuoteFollowUpNowAction(quoteId, preview.step);
                  setMsg({ ok: r.ok, text: r.message });
                  if (r.ok) {
                    setOpen(false);
                    router.refresh();
                  }
                })
              }
            >
              {pending ? "Sending…" : preview.kind === "CALL" ? "Add reminder" : "Send email"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
      <Status msg={msg} />
    </div>
  );
}

export function MarkLost({ quoteId, current }: { quoteId: string; current: { reason: QuoteLostReason | null; note: string | null; isLost: boolean } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<QuoteLostReason | "">(current.reason ?? "");
  const [note, setNote] = useState(current.note ?? "");
  const [msg, setMsg] = useState<Msg>(null);
  if (!open) {
    return (
      <div className="space-y-1">
        <Button type="button" size="sm" variant="outline" onClick={() => { setMsg(null); setOpen(true); }}>
          {current.isLost ? "Change lost reason" : "Mark as lost"}
        </Button>
        <Status msg={msg} />
      </div>
    );
  }
  return (
    <form
      className="space-y-2 rounded-lg border bg-muted/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!reason) {
          setMsg({ ok: false, text: "Choose why the quote was lost." });
          return;
        }
        start(async () => {
          const r = await markQuoteLostAction(quoteId, { reason, note });
          setMsg({ ok: r.ok, text: r.message });
          if (r.ok) {
            setOpen(false);
            router.refresh();
          }
        });
      }}
    >
      <div>
        <label className="text-xs font-medium" htmlFor="ql-reason">Why was it lost? *</label>
        <Select id="ql-reason" value={reason} onChange={(e) => setReason(e.target.value as QuoteLostReason)} required aria-required="true">
          <option value="" disabled>Choose a reason</option>
          {quoteLostReasons.map((r) => <option key={r} value={r}>{quoteLostReasonLabels[r]}</option>)}
        </Select>
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="ql-note">Note (optional)</label>
        <Textarea id="ql-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="e.g. Went with a cheaper local firm" />
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : current.isLost ? "Save reason" : "Mark as lost"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      <Status msg={msg} />
    </form>
  );
}
