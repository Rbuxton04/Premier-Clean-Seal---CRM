"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Mail, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { previewChaseAction, chaseNowAction, togglePauseChasingAction, type ChaserPreview } from "./actions";

/** Phase 2A, section 5 -- "Chase now" always previews before sending; "Pause chasing" is a plain toggle. */
export function ChaseControls({ invoiceId, paused }: { invoiceId: string; paused: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [preview, setPreview] = useState<ChaserPreview>(null);
  const [previewing, setPreviewing] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  function openPreview() {
    setResult(null);
    setPreviewing(true);
    startTransition(async () => {
      const p = await previewChaseAction(invoiceId);
      setPreview(p);
    });
  }

  function confirmSend() {
    startTransition(async () => {
      const r = await chaseNowAction(invoiceId);
      setResult(r.message);
      setPreviewing(false);
      setPreview(null);
      router.refresh();
    });
  }

  function togglePause() {
    startTransition(async () => {
      await togglePauseChasingAction(invoiceId, !paused);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {!previewing && (
          <Button type="button" variant="outline" size="sm" onClick={openPreview} disabled={pending}>
            {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />} Chase now
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={togglePause} disabled={pending}>
          {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          {paused ? "Resume chasing" : "Pause chasing"}
        </Button>
      </div>

      {paused && <p className="text-xs text-muted-foreground">Chasing is paused for this invoice -- no automatic step will fire until resumed.</p>}

      {previewing && pending && <p className="text-xs text-muted-foreground">Loading preview…</p>}
      {previewing && !pending && (
        preview ? (
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-xs text-muted-foreground">Preview -- step at day {preview.step.offsetDays >= 0 ? "+" : ""}{preview.step.offsetDays} from the due date:</p>
            <p className="text-sm font-medium">{preview.rendered.subject}</p>
            <p className="whitespace-pre-wrap text-xs text-muted-foreground">{preview.rendered.body}</p>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" onClick={confirmSend} disabled={pending}>{pending ? "Sending…" : "Send now"}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => { setPreviewing(false); setPreview(null); }}>Cancel</Button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No chaser step is available -- check that reminders are enabled for this sector, there is an email on file, and every step hasn&apos;t already been sent.</p>
        )
      )}
      {result && <p className="text-xs text-muted-foreground">{result}</p>}
    </div>
  );
}
