"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { leadSourceKindLabels, leadSourceKinds, type LeadSourceKind } from "@/lib/lead-source";
import { createLeadSourceAction, moveLeadSourceAction, savePartnerQuietDaysAction, updateLeadSourceAction } from "./actions";

// Phase 4A, section 2 -- rename, add, reorder and deactivate lead sources.
// Sources are never deleted: switching one off hides it from new enquiries
// but old enquiries keep it.

export type EditableSource = { id: string; name: string; kind: LeadSourceKind; active: boolean; enquiryCount: number };

function Status({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return <p role="status" className={msg.ok ? "text-xs text-emerald-700 dark:text-emerald-400" : "text-xs text-destructive"}>{msg.text}</p>;
}

function SourceRow({ source, first, last }: { source: EditableSource; first: boolean; last: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(source.name);
  const [kind, setKind] = useState<LeadSourceKind>(source.kind);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = name.trim() !== source.name || kind !== source.kind;

  const run = (fn: () => Promise<{ ok: boolean; message: string }>) => {
    setMsg(null);
    start(async () => {
      const r = await fn();
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) router.refresh();
    });
  };

  return (
    <li className={`rounded-lg border p-3 ${source.active ? "" : "bg-muted/40"}`}>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label className="text-xs font-medium" htmlFor={`ls-name-${source.id}`}>Name</label>
          <Input id={`ls-name-${source.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </div>
        <div>
          <label className="text-xs font-medium" htmlFor={`ls-kind-${source.id}`}>Counts as</label>
          <Select id={`ls-kind-${source.id}`} value={kind} onChange={(e) => setKind(e.target.value as LeadSourceKind)}>
            {leadSourceKinds.map((k) => <option key={k} value={k}>{leadSourceKindLabels[k]}</option>)}
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" size="icon" variant="ghost" disabled={pending || first} onClick={() => run(() => moveLeadSourceAction(source.id, "up"))} aria-label={`Move ${source.name} up`}>
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button type="button" size="icon" variant="ghost" disabled={pending || last} onClick={() => run(() => moveLeadSourceAction(source.id, "down"))} aria-label={`Move ${source.name} down`}>
            <ArrowDown className="h-4 w-4" />
          </Button>
          <Button type="button" size="sm" disabled={pending || !dirty || !name.trim()} onClick={() => run(() => updateLeadSourceAction(source.id, { name, kind, active: source.active }))}>Save</Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => run(() => updateLeadSourceAction(source.id, { name: source.name, kind: source.kind, active: !source.active }))}
          >
            {source.active ? "Switch off" : "Switch on"}
          </Button>
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{source.enquiryCount} {source.enquiryCount === 1 ? "enquiry" : "enquiries"}</span>
        {!source.active && <Badge variant="outline">Switched off -- not offered on new enquiries</Badge>}
        <Status msg={msg} />
      </div>
    </li>
  );
}

export function LeadSourceEditor({ sources }: { sources: EditableSource[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<LeadSourceKind>("OTHER");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  return (
    <div className="space-y-4">
      <ul className="space-y-2">
        {sources.map((s, i) => <SourceRow key={`${s.id}-${s.name}-${s.kind}-${s.active}`} source={s} first={i === 0} last={i === sources.length - 1} />)}
      </ul>
      <form
        className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          setMsg(null);
          start(async () => {
            const r = await createLeadSourceAction({ name, kind, active: true });
            setMsg({ ok: r.ok, text: r.message });
            if (r.ok) {
              setName("");
              router.refresh();
            }
          });
        }}
      >
        <div>
          <label className="text-xs font-medium" htmlFor="ls-new-name">New source</label>
          <Input id="ls-new-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Checkatrade" />
        </div>
        <div>
          <label className="text-xs font-medium" htmlFor="ls-new-kind">Counts as</label>
          <Select id="ls-new-kind" value={kind} onChange={(e) => setKind(e.target.value as LeadSourceKind)}>
            {leadSourceKinds.map((k) => <option key={k} value={k}>{leadSourceKindLabels[k]}</option>)}
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" disabled={pending || !name.trim()}><Plus className="h-3.5 w-3.5" /> Add</Button>
        </div>
        <div className="sm:col-span-3"><Status msg={msg} /></div>
      </form>
    </div>
  );
}

export function QuietDaysForm({ initial }: { initial: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [days, setDays] = useState(String(initial));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        start(async () => {
          const r = await savePartnerQuietDaysAction(days);
          setMsg({ ok: r.ok, text: r.message });
          if (r.ok) router.refresh();
        });
      }}
    >
      <div>
        <label className="text-xs font-medium" htmlFor="quiet-days">Flag partners with no referral for</label>
        <div className="flex items-center gap-2">
          <Input id="quiet-days" type="number" inputMode="numeric" min={14} max={730} value={days} onChange={(e) => setDays(e.target.value)} className="w-24" />
          <span className="text-sm">days</span>
        </div>
      </div>
      <Button type="submit" size="sm" disabled={pending || days === String(initial)}>Save</Button>
      <Status msg={msg} />
    </form>
  );
}
