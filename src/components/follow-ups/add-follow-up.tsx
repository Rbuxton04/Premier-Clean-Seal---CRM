"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { followUpKindLabels, followUpKinds } from "@/validators/follow-up";
import { createFollowUpAction } from "@/app/(crm)/follow-ups/actions";

// Phase 4A, section 1 -- "Add follow-up" on customer, enquiry, quote, job and
// partner pages (and the /follow-ups page itself, with no record link).

export type FollowUpLinks = { customerId?: string | null; enquiryId?: string | null; quoteId?: string | null; jobId?: string | null; referralPartnerId?: string | null; prospectId?: string | null };

export function AddFollowUp({
  links = {},
  defaultTitle = "",
  defaultKind = "CALL",
  defaultDate,
  dateHint,
  assignees,
  defaultAssigneeId,
  buttonLabel = "Add follow-up",
  startOpen = false,
}: {
  links?: FollowUpLinks;
  defaultTitle?: string;
  defaultKind?: (typeof followUpKinds)[number];
  /** Usually +3 working days (the owner's "email first, call 3-4 working days later" rule). */
  defaultDate: string;
  dateHint?: string;
  assignees: Array<{ id: string; name: string }>;
  defaultAssigneeId: string | null;
  buttonLabel?: string;
  startOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const blank = { title: defaultTitle, kind: defaultKind, dueDate: defaultDate, assignedToId: defaultAssigneeId ?? "", note: "" };
  const [form, setForm] = useState(blank);

  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Plus className="h-3.5 w-3.5" /> {buttonLabel}
      </Button>
    );
  }

  return (
    <form
      className="grid gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await createFollowUpAction({ ...form, note: form.note || null, assignedToId: form.assignedToId || null, ...links });
          if (!r.ok) {
            setError(r.message);
            return;
          }
          setForm(blank);
          setOpen(false);
          router.refresh();
        });
      }}
    >
      <div className="sm:col-span-2">
        <label className="text-xs font-medium" htmlFor="fu-new-title">What needs doing</label>
        <Input id="fu-new-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Call about the quote" required maxLength={200} autoFocus />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="fu-new-due">Due</label>
        <Input id="fu-new-due" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} required />
        {dateHint && <p className="mt-0.5 text-[11px] text-muted-foreground">{dateHint}</p>}
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="fu-new-kind">Type</label>
        <Select id="fu-new-kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as typeof form.kind })}>
          {followUpKinds.map((k) => <option key={k} value={k}>{followUpKindLabels[k]}</option>)}
        </Select>
      </div>
      <div className="sm:col-span-2">
        <label className="text-xs font-medium" htmlFor="fu-new-assign">Assigned to</label>
        <Select id="fu-new-assign" value={form.assignedToId} onChange={(e) => setForm({ ...form, assignedToId: e.target.value })}>
          <option value="">Unassigned</option>
          {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select>
      </div>
      <div className="sm:col-span-2">
        <label className="text-xs font-medium" htmlFor="fu-new-note">Note (optional)</label>
        <Textarea id="fu-new-note" rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </div>
      {error && <p role="alert" className="text-xs text-destructive sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Adding…" : "Add follow-up"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); setForm(blank); }}>Cancel</Button>
      </div>
    </form>
  );
}
