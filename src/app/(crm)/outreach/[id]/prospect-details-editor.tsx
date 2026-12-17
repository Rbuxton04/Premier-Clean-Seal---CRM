"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProspectForm, type ProspectFormValues } from "../prospect-form";
import { deleteProspectAction } from "../actions";

// Phase 4B -- "Edit details" and (Admin/Office) "Delete prospect" on the prospect page.
export function ProspectDetailsEditor({ id, initial, owners, canUpdate, canDelete }: { id: string; initial: ProspectFormValues; owners: Array<{ id: string; name: string }>; canUpdate: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!canUpdate && !canDelete) return null;
  return (
    <div className="space-y-2 pt-1">
      <div className="flex flex-wrap gap-2">
        {canUpdate && <Button type="button" size="sm" variant="outline" onClick={() => setOpen(!open)} aria-expanded={open}><Pencil className="h-4 w-4" /> Edit details</Button>}
        {canDelete && <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(true)}><Trash2 className="h-4 w-4" /> Delete</Button>}
      </div>
      {open && <ProspectForm mode="edit" id={id} initial={initial} owners={owners} />}
      {confirm && (
        <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm" role="alertdialog" aria-label="Delete prospect">
          <p>Delete this prospect? It leaves the board and its open follow-ups are removed. Its history is kept in backups.</p>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => start(async () => {
              const r = await deleteProspectAction(id);
              if (!r.ok) return setMsg(r.message);
              router.push("/outreach");
            })}>Delete prospect</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
          </div>
          {msg && <p role="alert" className="text-destructive">{msg}</p>}
        </div>
      )}
    </div>
  );
}
