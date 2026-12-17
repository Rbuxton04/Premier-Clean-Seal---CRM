"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { prospectTypeLabels, prospectTypes, type ProspectType } from "@/lib/outreach-rules";
import { createProspectAction, updateProspectAction } from "./actions";

// Phase 4B -- add / edit a prospect. "Create prospect" on a hotel page
// opens this prefilled from the hotel (name, address, rooms, site contact).

export type ProspectFormValues = {
  name: string;
  type: ProspectType;
  town: string;
  region: string;
  postcode: string;
  website: string;
  estimatedAnnualValue: string;
  rooms: string;
  source: string;
  notes: string;
  ownerId: string;
  hotelPropertyId: string;
  hotelGroupId: string;
  contactName: string;
  contactRole: string;
  contactEmail: string;
  contactPhone: string;
};

export const emptyProspect: ProspectFormValues = {
  name: "", type: "HOTEL", town: "", region: "", postcode: "", website: "", estimatedAnnualValue: "", rooms: "", source: "", notes: "", ownerId: "",
  hotelPropertyId: "", hotelGroupId: "", contactName: "", contactRole: "", contactEmail: "", contactPhone: "",
};

const roleSuggestions = ["General Manager", "Head of Housekeeping", "Facilities Manager", "Procurement", "Operations Manager", "Property Manager"];

export function ProspectForm({ mode, id, initial = emptyProspect, owners, hotelLabel }: { mode: "create" | "edit"; id?: string; initial?: ProspectFormValues; owners: Array<{ id: string; name: string }>; hotelLabel?: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; href?: string } | null>(null);
  const set = (patch: Partial<ProspectFormValues>) => setV({ ...v, ...patch });
  const field = (k: keyof ProspectFormValues) => v[k] || null;

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        start(async () => {
          const payload = {
            name: v.name, type: v.type, town: field("town"), region: field("region"), postcode: field("postcode"), website: field("website"),
            estimatedAnnualValue: v.estimatedAnnualValue || null, rooms: v.rooms || null, source: field("source"), notes: field("notes"), ownerId: field("ownerId"),
            hotelPropertyId: field("hotelPropertyId"), hotelGroupId: field("hotelGroupId"), referralPartnerId: null,
          };
          if (mode === "edit") {
            const r = await updateProspectAction(id!, payload);
            setMsg({ ok: r.ok, text: r.message });
            if (r.ok) router.refresh();
            return;
          }
          const contact = v.contactName.trim()
            ? { name: v.contactName, role: v.contactRole || null, email: v.contactEmail || null, phone: v.contactPhone || null, isPrimary: true, notes: null }
            : null;
          const r = await createProspectAction({ ...payload, contact });
          if (!r.ok) return setMsg({ ok: false, text: r.message });
          if (r.existing && r.id) return setMsg({ ok: false, text: r.message, href: `/outreach/${r.id}` });
          if (r.id) router.push(`/outreach/${r.id}`);
        });
      }}
    >
      {hotelLabel && (
        <p className="rounded-md border border-brand-plum/30 bg-brand-plum/5 p-2 text-xs sm:col-span-2">
          Linked to <strong>{hotelLabel}</strong> — the prospect page reads rooms and reseal info from the hotel record.
        </p>
      )}
      <div className="sm:col-span-2">
        <label className="text-xs font-medium" htmlFor="pr-name">Organisation name *</label>
        <Input id="pr-name" value={v.name} onChange={(e) => set({ name: e.target.value })} required maxLength={160} autoComplete="off" />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="pr-type">Type</label>
        <Select id="pr-type" value={v.type} onChange={(e) => set({ type: e.target.value as ProspectType })}>
          {prospectTypes.map((t) => <option key={t} value={t}>{prospectTypeLabels[t]}</option>)}
        </Select>
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="pr-owner">Owner</label>
        <Select id="pr-owner" value={v.ownerId} onChange={(e) => set({ ownerId: e.target.value })}>
          <option value="">{mode === "create" ? "Me" : "Nobody"}</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="pr-town">Town</label>
        <Input id="pr-town" value={v.town} onChange={(e) => set({ town: e.target.value })} maxLength={80} />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="pr-region">Region</label>
        <Input id="pr-region" value={v.region} onChange={(e) => set({ region: e.target.value })} maxLength={80} placeholder="e.g. West Yorkshire" />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="pr-postcode">Postcode</label>
        <Input id="pr-postcode" value={v.postcode} onChange={(e) => set({ postcode: e.target.value })} maxLength={12} autoCapitalize="characters" />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="pr-website">Website</label>
        <Input id="pr-website" value={v.website} onChange={(e) => set({ website: e.target.value })} maxLength={300} inputMode="url" placeholder="example.co.uk" />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="pr-value">Estimated annual value (£)</label>
        <Input id="pr-value" value={v.estimatedAnnualValue} onChange={(e) => set({ estimatedAnnualValue: e.target.value })} inputMode="decimal" />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="pr-rooms">Rooms {v.type === "HOTEL" || v.type === "HOTEL_GROUP" ? "" : "(hotels)"}</label>
        <Input id="pr-rooms" value={v.rooms} onChange={(e) => set({ rooms: e.target.value })} inputMode="numeric" />
      </div>
      <div className="sm:col-span-2">
        <label className="text-xs font-medium" htmlFor="pr-source">How we found them</label>
        <Input id="pr-source" value={v.source} onChange={(e) => set({ source: e.target.value })} maxLength={80} list="pr-source-list" placeholder="LinkedIn, drive-by, list…" />
        <datalist id="pr-source-list">
          {["LinkedIn", "Drive-by", "List", "Google search", "Recommendation", "Event"].map((s) => <option key={s} value={s} />)}
        </datalist>
      </div>

      {mode === "create" && (
        <fieldset className="grid gap-3 rounded-md border p-3 sm:col-span-2 sm:grid-cols-2">
          <legend className="px-1 text-xs font-medium">First contact (optional — business details only)</legend>
          <div>
            <label className="text-xs font-medium" htmlFor="pr-cname">Name</label>
            <Input id="pr-cname" value={v.contactName} onChange={(e) => set({ contactName: e.target.value })} maxLength={120} autoComplete="off" />
          </div>
          <div>
            <label className="text-xs font-medium" htmlFor="pr-crole">Role</label>
            <Input id="pr-crole" value={v.contactRole} onChange={(e) => set({ contactRole: e.target.value })} maxLength={80} list="pr-role-list" />
            <datalist id="pr-role-list">{roleSuggestions.map((r) => <option key={r} value={r} />)}</datalist>
          </div>
          <div>
            <label className="text-xs font-medium" htmlFor="pr-cemail">Work email</label>
            <Input id="pr-cemail" type="email" value={v.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} maxLength={200} />
          </div>
          <div>
            <label className="text-xs font-medium" htmlFor="pr-cphone">Work phone</label>
            <Input id="pr-cphone" type="tel" value={v.contactPhone} onChange={(e) => set({ contactPhone: e.target.value })} maxLength={40} />
          </div>
        </fieldset>
      )}

      <div className="sm:col-span-2">
        <label className="text-xs font-medium" htmlFor="pr-notes">Notes</label>
        <Textarea id="pr-notes" rows={3} value={v.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={4000} />
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : mode === "create" ? "Add prospect" : "Save changes"}</Button>
        {msg && (
          <p role="status" className={msg.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>
            {msg.text} {msg.href && <Link href={msg.href} className="text-primary underline">Open it</Link>}
          </p>
        )}
      </div>
    </form>
  );
}
