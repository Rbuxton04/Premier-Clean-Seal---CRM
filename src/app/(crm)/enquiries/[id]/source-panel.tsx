"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lightbulb, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { leadSourceKindLabels, partnerTradeLabels, partnerTrades, type LeadSourceKind } from "@/lib/lead-source";
import { setEnquirySourceAction } from "../actions";
import { quickCreatePartnerAction } from "../../partners/actions";

// Phase 4A, section 2 -- "Where did this enquiry come from?" A trade
// referral source asks for the partner (with "Add new partner" inline), a
// customer referral for the referring customer. The description-based
// suggestion is only ever a hint: nothing is saved until someone presses Save,
// and it never picks a partner.

type SourceOption = { id: string; name: string; kind: LeadSourceKind; active: boolean };
type PartnerOption = { id: string; name: string; company: string | null };
type CustomerOption = { id: string; name: string };

export function SourcePanel({
  enquiryId,
  current,
  sources,
  partners,
  customers,
  suggestedKind,
  canEdit,
  canAddPartner,
}: {
  enquiryId: string;
  current: { leadSourceId: string | null; referralPartnerId: string | null; referredByCustomerId: string | null; referrerName: string | null };
  sources: SourceOption[];
  partners: PartnerOption[];
  customers: CustomerOption[];
  suggestedKind: LeadSourceKind | null;
  canEdit: boolean;
  canAddPartner: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState(current);
  const [partnerList, setPartnerList] = useState(partners);
  const [customerText, setCustomerText] = useState(customers.find((c) => c.id === current.referredByCustomerId)?.name ?? "");
  const [adding, setAdding] = useState(false);
  const [newPartner, setNewPartner] = useState({ name: current.referrerName ?? "", company: "", trade: "PLUMBER" as (typeof partnerTrades)[number], phone: "" });

  const selected = sources.find((s) => s.id === form.leadSourceId) ?? null;
  const visibleSources = sources.filter((s) => s.active || s.id === current.leadSourceId);
  const suggestion = suggestedKind && !form.leadSourceId ? sources.find((s) => s.active && s.kind === suggestedKind) ?? null : null;
  const dirty = JSON.stringify(form) !== JSON.stringify(current);
  const customerOptions = useMemo(() => customers.map((c) => ({ value: c.id, label: c.name })), [customers]);

  function save() {
    setMessage(null);
    start(async () => {
      const r = await setEnquirySourceAction(enquiryId, form);
      setMessage({ ok: r.ok, text: r.message });
      if (r.ok) router.refresh();
    });
  }

  function addPartner() {
    setMessage(null);
    start(async () => {
      const r = await quickCreatePartnerAction({ ...newPartner, company: newPartner.company || null, phone: newPartner.phone || null });
      if (!r.ok || !r.id) {
        setMessage({ ok: false, text: r.message });
        return;
      }
      setPartnerList([...partnerList, { id: r.id, name: newPartner.name, company: newPartner.company || null }].sort((a, b) => a.name.localeCompare(b.name)));
      setForm({ ...form, referralPartnerId: r.id });
      setAdding(false);
      setMessage({ ok: true, text: `${newPartner.name} added -- press Save to link them.` });
    });
  }

  if (!canEdit) {
    return (
      <p className="text-sm">
        {selected ? selected.name : <span className="text-muted-foreground">Unknown source</span>}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <label className="text-xs font-medium" htmlFor="enq-source">Source</label>
        <Select id="enq-source" value={form.leadSourceId ?? ""} onChange={(e) => setForm({ ...form, leadSourceId: e.target.value || null })}>
          <option value="">Unknown source</option>
          {visibleSources.map((s) => (
            <option key={s.id} value={s.id}>{s.name}{s.active ? "" : " (no longer used)"}</option>
          ))}
        </Select>
        {selected && selected.name !== leadSourceKindLabels[selected.kind] && <p className="mt-0.5 text-[11px] text-muted-foreground">Counts as: {leadSourceKindLabels[selected.kind]}</p>}
      </div>

      {suggestion && (
        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            The description suggests <strong>{suggestion.name}</strong>.{" "}
            <button type="button" className="font-medium underline" onClick={() => setForm({ ...form, leadSourceId: suggestion.id })}>Use it</button>
          </span>
        </div>
      )}

      {selected?.kind === "REFERRAL_PARTNER" && (
        <div className="space-y-2">
          <div>
            <label className="text-xs font-medium" htmlFor="enq-partner">Referral partner</label>
            <Select id="enq-partner" value={form.referralPartnerId ?? ""} onChange={(e) => setForm({ ...form, referralPartnerId: e.target.value || null })}>
              <option value="">Not linked yet</option>
              {partnerList.map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.company ? ` (${p.company})` : ""}</option>
              ))}
            </Select>
          </div>
          {canAddPartner && !adding && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(true)}>
              <Plus className="h-3.5 w-3.5" /> Add new partner
            </Button>
          )}
          {adding && (
            <div className="space-y-2 rounded-md border bg-muted/30 p-2">
              <div>
                <label className="text-xs font-medium" htmlFor="np-name">Name</label>
                <Input id="np-name" value={newPartner.name} onChange={(e) => setNewPartner({ ...newPartner, name: e.target.value })} required />
              </div>
              <div>
                <label className="text-xs font-medium" htmlFor="np-company">Company (optional)</label>
                <Input id="np-company" value={newPartner.company} onChange={(e) => setNewPartner({ ...newPartner, company: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium" htmlFor="np-trade">Trade</label>
                <Select id="np-trade" value={newPartner.trade} onChange={(e) => setNewPartner({ ...newPartner, trade: e.target.value as typeof newPartner.trade })}>
                  {partnerTrades.map((t) => <option key={t} value={t}>{partnerTradeLabels[t]}</option>)}
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium" htmlFor="np-phone">Phone (optional)</label>
                <Input id="np-phone" type="tel" value={newPartner.phone} onChange={(e) => setNewPartner({ ...newPartner, phone: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <Button type="button" size="sm" disabled={pending || !newPartner.name.trim()} onClick={addPartner}>Add partner</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
              </div>
            </div>
          )}
        </div>
      )}

      {(selected?.kind === "REFERRAL_PARTNER" || form.referrerName) && (
        <div>
          <label className="text-xs font-medium" htmlFor="enq-referrer">Tradesperson&apos;s name (as given)</label>
          <Input id="enq-referrer" value={form.referrerName ?? ""} onChange={(e) => setForm({ ...form, referrerName: e.target.value || null })} placeholder="e.g. Dave the plumber" />
          {current.referrerName && !current.referralPartnerId && <p className="mt-0.5 text-[11px] text-muted-foreground">From the website form -- link the right partner above.</p>}
        </div>
      )}

      {selected?.kind === "CUSTOMER_REFERRAL" && (
        <div>
          <label className="text-xs font-medium" htmlFor="enq-referred-by">Referred by (customer)</label>
          <Combobox
            id="enq-referred-by"
            options={customerOptions}
            value={customerText}
            placeholder="Start typing a customer's name"
            onChange={(t) => {
              setCustomerText(t);
              if (!t) setForm({ ...form, referredByCustomerId: null });
            }}
            onSelect={(o) => {
              setCustomerText(o.label);
              setForm({ ...form, referredByCustomerId: o.value });
            }}
          />
          {form.referredByCustomerId && (
            <Link href={`/customers/${form.referredByCustomerId}`} className="mt-0.5 inline-block text-[11px] text-primary hover:underline">Open customer</Link>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        <Button type="button" size="sm" disabled={pending || !dirty} onClick={save}>{pending ? "Saving…" : "Save source"}</Button>
        {message && <p role="status" className={message.ok ? "text-xs text-emerald-700 dark:text-emerald-400" : "text-xs text-destructive"}>{message.text}</p>}
      </div>
    </div>
  );
}
