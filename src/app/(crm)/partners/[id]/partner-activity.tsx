"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageSquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { partnerActivityKindLabels, partnerActivityKinds, type PartnerActivityKind } from "@/lib/lead-source";
import { linkEnquiryToPartnerAction, logPartnerActivityAction } from "../actions";

// Phase 4A, section 3 -- "Log contact" (call, visit, message, note).
export function LogContact({ partnerId }: { partnerId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<PartnerActivityKind>("CALL");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <MessageSquarePlus className="h-3.5 w-3.5" /> Log contact
      </Button>
    );
  }
  return (
    <form
      className="space-y-2 rounded-lg border bg-muted/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        start(async () => {
          const r = await logPartnerActivityAction(partnerId, { kind, note: note || null });
          if (!r.ok) return setMsg(r.message);
          setNote("");
          setOpen(false);
          router.refresh();
        });
      }}
    >
      <div>
        <label className="text-xs font-medium" htmlFor="pa-kind">What happened</label>
        <Select id="pa-kind" value={kind} onChange={(e) => setKind(e.target.value as PartnerActivityKind)}>
          {partnerActivityKinds.map((k) => <option key={k} value={k}>{partnerActivityKindLabels[k]}</option>)}
        </Select>
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="pa-note">Note</label>
        <Textarea id="pa-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Dropped off cards, has 2 bathrooms coming up in Jan" />
      </div>
      {msg && <p role="alert" className="text-xs text-destructive">{msg}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>Save</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

/** "Link to this partner" next to an enquiry whose website-form tradesperson name looks like theirs. */
export function LinkEnquiryButton({ partnerId, enquiryId }: { partnerId: string; enquiryId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await linkEnquiryToPartnerAction(partnerId, enquiryId);
            if (!r.ok) return setMsg(r.message);
            router.refresh();
          })
        }
      >
        Link to this partner
      </Button>
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </span>
  );
}
