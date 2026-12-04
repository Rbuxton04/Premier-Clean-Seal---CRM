"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { partnerStatusLabels, partnerStatuses, partnerTradeLabels, partnerTrades, type PartnerStatus, type PartnerTrade } from "@/lib/lead-source";
import { createPartnerAction, updatePartnerAction } from "./actions";

// Phase 4A, section 3 -- add / edit a referral partner.

export type PartnerFormValues = {
  name: string;
  company: string;
  trade: PartnerTrade;
  phone: string;
  email: string;
  area: string;
  notes: string;
  status: PartnerStatus;
  customerId: string;
};

export const emptyPartner: PartnerFormValues = { name: "", company: "", trade: "PLUMBER", phone: "", email: "", area: "", notes: "", status: "ACTIVE", customerId: "" };

export function PartnerForm({
  mode,
  id,
  initial = emptyPartner,
  customers,
}: {
  mode: "create" | "edit";
  id?: string;
  initial?: PartnerFormValues;
  customers: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<PartnerFormValues>) => setV({ ...v, ...patch });

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        start(async () => {
          const payload = { ...v, company: v.company || null, phone: v.phone || null, email: v.email || null, area: v.area || null, notes: v.notes || null, customerId: v.customerId || null };
          const r = mode === "create" ? await createPartnerAction(payload) : await updatePartnerAction(id!, payload);
          setMsg({ ok: r.ok, text: r.message });
          if (!r.ok) return;
          if (mode === "create" && r.id) router.push(`/partners/${r.id}`);
          else router.refresh();
        });
      }}
    >
      <div>
        <label className="text-xs font-medium" htmlFor="p-name">Name *</label>
        <Input id="p-name" value={v.name} onChange={(e) => set({ name: e.target.value })} required maxLength={120} autoComplete="off" />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="p-company">Company</label>
        <Input id="p-company" value={v.company} onChange={(e) => set({ company: e.target.value })} maxLength={120} />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="p-trade">Trade</label>
        <Select id="p-trade" value={v.trade} onChange={(e) => set({ trade: e.target.value as PartnerTrade })}>
          {partnerTrades.map((t) => <option key={t} value={t}>{partnerTradeLabels[t]}</option>)}
        </Select>
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="p-status">Status</label>
        <Select id="p-status" value={v.status} onChange={(e) => set({ status: e.target.value as PartnerStatus })}>
          {partnerStatuses.map((s) => <option key={s} value={s}>{partnerStatusLabels[s]}</option>)}
        </Select>
        <p className="mt-0.5 text-[11px] text-muted-foreground">Prospect = not referring yet. Only Active partners get &quot;gone quiet&quot; reminders.</p>
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="p-phone">Phone</label>
        <Input id="p-phone" type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={40} />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="p-email">Email</label>
        <Input id="p-email" type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} maxLength={200} />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="p-area">Area</label>
        <Input id="p-area" value={v.area} onChange={(e) => set({ area: e.target.value })} maxLength={80} placeholder="e.g. Leeds North" />
      </div>
      <div>
        <label className="text-xs font-medium" htmlFor="p-customer">Also a customer?</label>
        <Select id="p-customer" value={v.customerId} onChange={(e) => set({ customerId: e.target.value })}>
          <option value="">No</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </div>
      <div className="sm:col-span-2">
        <label className="text-xs font-medium" htmlFor="p-notes">Notes</label>
        <Textarea id="p-notes" rows={3} value={v.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={4000} />
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : mode === "create" ? "Add partner" : "Save changes"}</Button>
        {msg && <p role="status" className={msg.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>{msg.text}</p>}
      </div>
    </form>
  );
}
