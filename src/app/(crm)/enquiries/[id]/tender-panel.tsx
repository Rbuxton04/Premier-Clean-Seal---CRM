"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Gavel } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { TENDER_DEFAULT_TIME, TENDER_PREP_WORKING_DAYS } from "@/lib/tender-math";
import { enquiryStageLabels } from "@/validators/enquiry";
import { markTenderSubmittedAction, reopenTenderAction, saveTenderAction } from "../actions";

// Phase 4B, section 4 -- the Tender panel on a commercial enquiry. Ticking
// "This is a tender" reveals the fields; saving a due date sets a "Prepare
// tender" follow-up 5 working days before it. "Mark submitted" stops the
// alerts and moves the enquiry on.

export type TenderPanelProps = {
  enquiryId: string;
  canEdit: boolean;
  isTender: boolean;
  dueDate: string | null;
  dueTime: string | null;
  reference: string | null;
  portal: string | null;
  submittedAt: string | null;
  countdown: string | null;
  urgent: boolean;
  overdue: boolean;
  /** The open prep follow-up's date, if there is one. */
  prepDate: string | null;
};

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function TenderPanel(p: TenderPanelProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [isTender, setIsTender] = useState(p.isTender);
  const [dueDate, setDueDate] = useState(p.dueDate ?? "");
  const [dueTime, setDueTime] = useState(p.dueTime ?? TENDER_DEFAULT_TIME);
  const [reference, setReference] = useState(p.reference ?? "");
  const [portal, setPortal] = useState(p.portal ?? "");
  const [stage, setStage] = useState<"QUOTED" | "WAITING_DECISION">("QUOTED");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const submitted = p.submittedAt != null;

  const save = (nextIsTender = isTender) =>
    start(async () => {
      const r = await saveTenderAction(p.enquiryId, { isTender: nextIsTender, dueDate: nextIsTender ? dueDate : dueDate || null, dueTime, reference, portal });
      setMsg({ ok: r.ok, text: r.ok && r.prepDate ? `${r.message} -- "Prepare tender" follow-up set for ${fmt(r.prepDate)}` : r.message });
      if (r.ok) router.refresh();
      else if (!nextIsTender) setIsTender(true);
    });

  const submit = () =>
    start(async () => {
      const r = await markTenderSubmittedAction(p.enquiryId, { stage });
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) router.refresh();
    });

  const reopen = () =>
    start(async () => {
      const r = await reopenTenderAction(p.enquiryId);
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) router.refresh();
    });

  return (
    <div className="space-y-3 text-sm">
      <label className="flex min-h-10 items-center gap-2 font-medium">
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={isTender}
          disabled={!p.canEdit || pending}
          onChange={(e) => {
            setIsTender(e.target.checked);
            // Turning it off saves straight away (stops the reminders); turning it on waits for the due date.
            if (!e.target.checked && p.isTender) save(false);
          }}
        />
        <Gavel className="h-4 w-4 text-brand-plum" aria-hidden /> This is a tender
      </label>

      {isTender && p.isTender && p.countdown && (
        <p className={cn("rounded-md border px-2 py-1.5", submitted ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40" : p.urgent ? "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200" : "bg-muted/40")}>
          {submitted ? (
            <span className="flex items-center gap-1"><CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden /> Submitted {new Date(p.submittedAt as string).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })}</span>
          ) : (
            <span className={cn(p.overdue && "font-bold")}>{p.countdown}</span>
          )}
          {!submitted && p.prepDate && <span className="block text-xs text-muted-foreground">Prepare-tender follow-up: {fmt(p.prepDate)}</span>}
        </p>
      )}

      {isTender && (
        <div className="space-y-2">
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div>
              <label htmlFor="tDue" className="text-xs font-medium">Due date</label>
              <Input id="tDue" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={!p.canEdit || submitted} required />
            </div>
            <div>
              <label htmlFor="tTime" className="text-xs font-medium">Time</label>
              <Input id="tTime" type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} disabled={!p.canEdit || submitted} className="w-32" />
            </div>
          </div>
          <div>
            <label htmlFor="tRef" className="text-xs font-medium">Tender reference</label>
            <Input id="tRef" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} disabled={!p.canEdit} placeholder="e.g. NHS-2027-014" />
          </div>
          <div>
            <label htmlFor="tPortal" className="text-xs font-medium">Portal</label>
            <Input id="tPortal" value={portal} onChange={(e) => setPortal(e.target.value)} maxLength={200} disabled={!p.canEdit} placeholder="e.g. Proactis, Delta eSourcing, or a link" />
          </div>
          <p className="text-xs text-muted-foreground">
            Alerts on the dashboard 7 and 2 days before; a &quot;Prepare tender&quot; follow-up {TENDER_PREP_WORKING_DAYS} working days before.
          </p>
          {p.canEdit && <Button type="button" size="sm" onClick={() => save(true)} disabled={pending || !dueDate}>{pending ? "Saving…" : "Save tender"}</Button>}
        </div>
      )}

      {isTender && p.isTender && p.canEdit && (
        <div className="space-y-2 border-t pt-3">
          {submitted ? (
            <Button type="button" size="sm" variant="ghost" onClick={reopen} disabled={pending}>Not submitted after all</Button>
          ) : (
            <>
              <label htmlFor="tStage" className="text-xs font-medium">After submitting, move the enquiry to</label>
              <div className="flex flex-wrap gap-2">
                <Select id="tStage" value={stage} onChange={(e) => setStage(e.target.value as typeof stage)} className="w-auto">
                  <option value="QUOTED">{enquiryStageLabels.QUOTED}</option>
                  <option value="WAITING_DECISION">{enquiryStageLabels.WAITING_DECISION}</option>
                </Select>
                <Button type="button" size="sm" onClick={submit} disabled={pending}><CheckCircle2 className="h-4 w-4" /> Mark submitted</Button>
              </div>
            </>
          )}
        </div>
      )}

      {msg && <p role="status" className={msg.ok ? "text-xs text-emerald-700 dark:text-emerald-400" : "text-xs text-destructive"}>{msg.text}</p>}
    </div>
  );
}
