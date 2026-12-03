"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { formatGBP } from "@/lib/utils";
import type { InvoiceLinkPlan } from "@/lib/xero/existing-invoice-match";
import { confirmInvoiceLinksAction } from "../actions";
import { bulkSendToXeroAction } from "@/app/(crm)/invoices/actions";

/** Phase 2B, section 4.6 -- confirm matches (confident ones pre-ticked); optionally send unmatched old invoices. */
export function LinkInvoicesForm({ plan }: { plan: InvoiceLinkPlan }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [ticked, setTicked] = useState<Set<string>>(new Set(plan.matches.filter((m) => m.confident).map((m) => m.crm.id)));
  const [toSend, setToSend] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const flip = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  function linkTicked() {
    const pairs = plan.matches.filter((m) => ticked.has(m.crm.id)).map((m) => ({ invoiceId: m.crm.id, xeroInvoiceId: m.xero.invoiceId }));
    startTransition(async () => {
      const r = await confirmInvoiceLinksAction(pairs);
      setMessage({ ok: r.ok, text: r.message });
      router.refresh();
    });
  }

  function sendSelected() {
    if (!window.confirm(`Send ${toSend.size} old invoice${toSend.size === 1 ? "" : "s"} to Xero as new? Only do this for invoices that are definitely not in Xero already.`)) return;
    startTransition(async () => {
      const r = await bulkSendToXeroAction(Array.from(toSend));
      setMessage({ ok: r.ok, text: r.message });
      setToSend(new Set());
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {message && <p role="status" className={message.ok ? "rounded-md bg-emerald-50 p-3 text-sm text-emerald-800" : "rounded-md bg-amber-50 p-3 text-sm text-amber-900"}>{message.text}</p>}

      <section className="space-y-3" aria-labelledby="matches-heading">
        <h2 id="matches-heading" className="font-medium">Matches found ({plan.matches.length})</h2>
        {plan.matches.length === 0 ? (
          <p className="text-sm text-muted-foreground">No CRM invoice numbers match an invoice in Xero.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Ticked = same number, same contact and same total. Check anything unticked before linking it.</p>
            <ul className="divide-y rounded-md border">
              {plan.matches.map((m) => (
                <li key={m.crm.id} className="flex items-start gap-3 px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={ticked.has(m.crm.id)}
                    onChange={() => setTicked((t) => flip(t, m.crm.id))}
                    aria-label={`Link ${m.crm.invoiceNumber} to the Xero invoice for ${m.xero.contactName}`}
                    className="mt-1 h-4 w-4 accent-[#3C2263]"
                  />
                  <div className="flex-1">
                    <p>
                      <span className="font-medium">{m.crm.invoiceNumber}</span> -- {m.crm.customerName}, {formatGBP(m.crm.amount)}
                      <span className="text-muted-foreground"> ↔ Xero: {m.xero.contactName}, {formatGBP(m.xero.total)}, {m.xero.status.toLowerCase()}</span>
                    </p>
                    {m.notes.map((n) => <p key={n} className="text-xs text-amber-800">{n}</p>)}
                  </div>
                </li>
              ))}
            </ul>
            <Button type="button" size="sm" onClick={linkTicked} disabled={pending || ticked.size === 0}>
              {pending ? "Linking…" : `Link ${ticked.size} ticked`}
            </Button>
          </>
        )}
      </section>

      {plan.ambiguous.length > 0 && (
        <section className="space-y-2" aria-labelledby="ambiguous-heading">
          <h2 id="ambiguous-heading" className="font-medium">Can&apos;t tell which ({plan.ambiguous.length})</h2>
          <p className="text-sm text-muted-foreground">These numbers appear on more than one invoice in Xero. Sort them out in Xero (or link the customer to the right contact first), then reload this page.</p>
          <ul className="list-disc pl-5 text-sm">
            {plan.ambiguous.map((a) => (
              <li key={a.crm.id}>{a.crm.invoiceNumber} -- in Xero for {a.xero.map((x) => x.contactName).join(" and ")}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3" aria-labelledby="unmatched-heading">
        <h2 id="unmatched-heading" className="font-medium">Not in Xero ({plan.unmatched.length})</h2>
        <p className="text-sm text-muted-foreground">These stay CRM-only unless you tick them and send them.</p>
        {plan.unmatched.length > 0 && (
          <>
            <ul className="max-h-96 divide-y overflow-y-auto rounded-md border">
              {plan.unmatched.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={toSend.has(u.id)}
                    onChange={() => setToSend((t) => flip(t, u.id))}
                    aria-label={`Send ${u.invoiceNumber} to Xero`}
                    className="h-4 w-4 accent-[#3C2263]"
                  />
                  <span><span className="font-medium">{u.invoiceNumber}</span> -- {u.customerName}, {formatGBP(u.amount)}</span>
                </li>
              ))}
            </ul>
            <Button type="button" size="sm" variant="outline" onClick={sendSelected} disabled={pending || toSend.size === 0}>
              {pending ? "Sending…" : `Send ${toSend.size} selected to Xero`}
            </Button>
          </>
        )}
      </section>
    </div>
  );
}
