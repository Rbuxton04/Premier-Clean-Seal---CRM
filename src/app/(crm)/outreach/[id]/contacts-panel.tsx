"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Mail, Phone, Pencil, Trash2, UserPlus, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { telHref } from "@/lib/follow-up-math";
import { addProspectContactAction, eraseProspectContactAction, updateProspectContactAction } from "../actions";

// Phase 4B -- a prospect's business contacts: tap-to-call, mailto:, add /
// edit, and "Delete contact", which really erases their details.

type Contact = { id: string; name: string; role: string | null; email: string | null; phone: string | null; isPrimary: boolean; notes: string | null };
type Draft = { name: string; role: string; email: string; phone: string; isPrimary: boolean; notes: string };
const blank: Draft = { name: "", role: "", email: "", phone: "", isPrimary: false, notes: "" };

function ContactForm({ initial, onSave, onCancel, pending }: { initial: Draft; onSave: (d: Draft) => void; onCancel: () => void; pending: boolean }) {
  const [d, setD] = useState(initial);
  const set = (p: Partial<Draft>) => setD({ ...d, ...p });
  return (
    <form className="grid gap-2 rounded-md border bg-muted/30 p-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); onSave(d); }}>
      <Input aria-label="Name" placeholder="Name *" value={d.name} onChange={(e) => set({ name: e.target.value })} required maxLength={120} />
      <Input aria-label="Role" placeholder="Role (e.g. General Manager)" value={d.role} onChange={(e) => set({ role: e.target.value })} maxLength={80} />
      <Input aria-label="Work email" type="email" placeholder="Work email" value={d.email} onChange={(e) => set({ email: e.target.value })} maxLength={200} />
      <Input aria-label="Work phone" type="tel" placeholder="Work phone" value={d.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={40} />
      <Input aria-label="Notes" placeholder="Notes" value={d.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={1000} className="sm:col-span-2" />
      <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0"><Checkbox checked={d.isPrimary} onChange={(e) => set({ isPrimary: e.target.checked })} /> Main contact</label>
      <div className="flex gap-2 sm:justify-end">
        <Button type="submit" size="sm" disabled={pending}>Save</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      <p className="text-[11px] text-muted-foreground sm:col-span-2">Business contact details only.</p>
    </form>
  );
}

export function ContactsPanel({ prospectId, contacts, canUpdate }: { prospectId: string; contacts: Contact[]; canUpdate: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const payload = (d: Draft) => ({ name: d.name, role: d.role || null, email: d.email || null, phone: d.phone || null, isPrimary: d.isPrimary, notes: d.notes || null });
  const done = (r: { ok: boolean; message: string }) => {
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok) {
      setAdding(false);
      setEditing(null);
      setConfirming(null);
      router.refresh();
    }
  };

  return (
    <div className="space-y-2">
      {contacts.length === 0 && !adding && <p className="text-sm text-muted-foreground">No contacts yet.</p>}
      <ul className="space-y-2">
        {contacts.map((c) =>
          editing === c.id ? (
            <li key={c.id}>
              <ContactForm initial={{ name: c.name, role: c.role ?? "", email: c.email ?? "", phone: c.phone ?? "", isPrimary: c.isPrimary, notes: c.notes ?? "" }} pending={pending}
                onCancel={() => setEditing(null)} onSave={(d) => start(async () => done(await updateProspectContactAction(c.id, payload(d))))} />
            </li>
          ) : (
            <li key={c.id} className="rounded-md border p-2 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">
                    {c.name} {c.isPrimary && <Star className="inline h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-label="Main contact" />}
                  </p>
                  {c.role && <p className="text-xs text-muted-foreground">{c.role}</p>}
                  {c.notes && <p className="text-xs text-muted-foreground">{c.notes}</p>}
                </div>
                {canUpdate && (
                  <div className="flex gap-1">
                    <Button type="button" size="icon" variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c.id)}><Pencil className="h-4 w-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label={`Delete ${c.name}`} onClick={() => setConfirming(c.id)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {telHref(c.phone) && (
                  <a href={telHref(c.phone)!} className="inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-accent sm:min-h-9"><Phone className="h-4 w-4" /> {c.phone}</a>
                )}
                {c.email && (
                  <a href={`mailto:${c.email}`} className="inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-accent sm:min-h-9"><Mail className="h-4 w-4 shrink-0" /> <span className="truncate">{c.email}</span></a>
                )}
              </div>
              {confirming === c.id && (
                <div className="mt-2 space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-2" role="alertdialog" aria-label={`Delete ${c.name}`}>
                  <p className="text-xs">This erases {c.name}&apos;s name, role, email, phone and notes for good (for a data-removal request, or someone who has left). Past activity stays, shown as &quot;Erased contact&quot;.</p>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => start(async () => done(await eraseProspectContactAction(c.id)))}>Delete and erase</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
                  </div>
                </div>
              )}
            </li>
          ),
        )}
      </ul>
      {adding ? (
        <ContactForm initial={{ ...blank, isPrimary: contacts.length === 0 }} pending={pending} onCancel={() => setAdding(false)} onSave={(d) => start(async () => done(await addProspectContactAction(prospectId, payload(d))))} />
      ) : (
        canUpdate && <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Add contact</Button>
      )}
      {msg && <p role="status" className={msg.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>{msg.text}</p>}
    </div>
  );
}
