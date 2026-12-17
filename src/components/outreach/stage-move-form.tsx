"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { notNowQuickPicks, prospectStageLabels, stageMovePrompt, type ProspectStage } from "@/lib/outreach-rules";
import { changeProspectStageAction } from "@/app/(crm)/outreach/actions";

// Phase 4B -- what moving a prospect to a stage asks for first (the board's
// drag and the prospect page's buttons share it): NOT_NOW a recontact date
// (3 / 6 / 12 month quick picks), LOST a reason, WON the customer to link.

const lostReasons = ["Using another contractor", "No budget", "Not the decision maker", "No need", "No response", "Other"];

export function StageMoveForm({
  prospectId,
  to,
  today,
  customers,
  currentCustomerId,
  onDone,
  onCancel,
}: {
  prospectId: string;
  to: ProspectStage;
  today: string;
  customers: Array<{ id: string; name: string; company: string | null }>;
  currentCustomerId?: string | null;
  onDone: (to: ProspectStage) => void;
  onCancel: () => void;
}) {
  const [pending, start] = useTransition();
  const prompt = stageMovePrompt(to);
  const picks = notNowQuickPicks(today);
  const [date, setDate] = useState(picks[0].date);
  const [reason, setReason] = useState(lostReasons[0]);
  const [reasonText, setReasonText] = useState("");
  const [customerId, setCustomerId] = useState(currentCustomerId ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  const submit = () => {
    setMsg(null);
    start(async () => {
      const lostReason = reason === "Other" ? reasonText.trim() || null : reasonText.trim() ? `${reason}: ${reasonText.trim()}` : reason;
      const r = await changeProspectStageAction(prospectId, {
        stage: to,
        notNowUntil: to === "NOT_NOW" ? date : null,
        lostReason: to === "LOST" ? lostReason : null,
        customerId: to === "WON" ? customerId || null : null,
      });
      if (!r.ok) return setMsg(r.message);
      onDone(to);
    });
  };

  return (
    <div className="space-y-3 rounded-lg border bg-background p-3 shadow-sm" role="group" aria-label={`Move to ${prospectStageLabels[to]}`}>
      <p className="text-sm font-medium">Move to {prospectStageLabels[to]}</p>
      {prompt === "NOT_NOW_DATE" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">They drop off the board until then; one call reminder is set for that day.</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Recontact on">
            {picks.map((p) => (
              <button
                key={p.months}
                type="button"
                role="radio"
                aria-checked={date === p.date}
                onClick={() => setDate(p.date)}
                className={`min-h-11 rounded-full px-3 text-xs font-medium sm:min-h-8 ${date === p.date ? "bg-brand-plum text-white" : "border hover:bg-accent"}`}
              >
                {p.months} months · {fmt(p.date)}
              </button>
            ))}
          </div>
          <label className="block text-xs font-medium" htmlFor={`nn-${prospectId}`}>Recontact on</label>
          <Input id={`nn-${prospectId}`} type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="max-w-[12rem]" />
        </div>
      )}
      {prompt === "LOST_REASON" && (
        <div className="space-y-2">
          <label className="block text-xs font-medium" htmlFor={`lr-${prospectId}`}>Why was it lost?</label>
          <Select id={`lr-${prospectId}`} value={reason} onChange={(e) => setReason(e.target.value)}>
            {lostReasons.map((r) => <option key={r}>{r}</option>)}
          </Select>
          <Input aria-label="Details" placeholder={reason === "Other" ? "Say why (required)" : "Details (optional)"} value={reasonText} onChange={(e) => setReasonText(e.target.value)} maxLength={400} />
        </div>
      )}
      {prompt === "LINK_CUSTOMER" && (
        <div className="space-y-1">
          <label className="block text-xs font-medium" htmlFor={`wc-${prospectId}`}>Customer they became</label>
          <Select id={`wc-${prospectId}`} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            <option value="">Not linked yet</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` (${c.company})` : ""}</option>)}
          </Select>
          <p className="text-[11px] text-muted-foreground">&quot;Convert to enquiry&quot; on the prospect page creates the customer for you if there isn&apos;t one.</p>
        </div>
      )}
      {prompt === "OFFER_ENQUIRY" && <p className="text-xs text-muted-foreground">After this you can create an enquiry with the site-visit date from the prospect page.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={submit} disabled={pending || (to === "LOST" && reason === "Other" && !reasonText.trim())}>
          {pending ? "Moving…" : `Move to ${prospectStageLabels[to]}`}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={pending}>Cancel</Button>
      </div>
      {msg && <p role="alert" className="text-sm text-destructive">{msg}</p>}
    </div>
  );
}
