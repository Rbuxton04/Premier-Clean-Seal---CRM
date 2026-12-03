"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  findXeroContactMatchAction, searchXeroContactsAction, linkXeroContactAction, createXeroContactAction,
  type XeroContactLookup,
} from "@/app/(crm)/customers/[id]/xero-actions";
import type { XeroContactCandidate } from "@/lib/xero/contact-match";

/**
 * Phase 2B, section 3 -- pick which Xero contact a customer is, or create
 * a new one. Loads Xero's own suggestions on open (email, then name/
 * company), with a free-text search for anything else. Used on the
 * customer page (Find/Change) and on an invoice whose push stopped for a
 * contact choice. Calls onLinked after a successful link/create.
 */
export function XeroContactPicker({ customerId, onLinked, onCancel }: { customerId: string; onLinked?: () => void; onCancel?: () => void }) {
  const router = useRouter();
  const [lookup, setLookup] = useState<XeroContactLookup | null>(null);
  const [term, setTerm] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    findXeroContactMatchAction(customerId).then((r) => {
      if (!cancelled) setLookup(r);
    });
    return () => {
      cancelled = true;
    };
  }, [customerId]);

  function search(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => setLookup(await searchXeroContactsAction(term)));
  }

  function finish(result: { ok: boolean; message: string }) {
    setMessage({ ok: result.ok, text: result.message });
    if (result.ok) {
      onLinked?.();
      router.refresh();
    }
  }

  function link(c: XeroContactCandidate) {
    startTransition(async () => finish(await linkXeroContactAction(customerId, c.contactId)));
  }

  function createNew() {
    if (!window.confirm("Create a new contact in Xero for this customer? Only do this if none of the contacts listed is them.")) return;
    startTransition(async () => finish(await createXeroContactAction(customerId)));
  }

  return (
    <div className="space-y-3 rounded-md border bg-muted/20 p-3">
      <form onSubmit={search} className="flex items-end gap-2" role="search">
        <div className="flex-1 space-y-1">
          <label htmlFor={`xero-search-${customerId}`} className="text-xs font-medium">Search Xero contacts</label>
          <Input id={`xero-search-${customerId}`} value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Name, company or email" />
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={pending || term.trim().length < 2}>
          <Search className="h-3.5 w-3.5" /> Search
        </Button>
      </form>

      {!lookup && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Looking in Xero…</p>}
      {lookup && !lookup.ok && <p role="alert" className="text-xs text-destructive">{lookup.message}</p>}
      {lookup?.ok && (
        <div className="space-y-2">
          {lookup.reason && <p className="text-xs text-muted-foreground">{lookup.reason}</p>}
          {lookup.candidates.length > 0 && (
            <ul className="divide-y rounded-md border bg-background" aria-label="Xero contacts">
              {lookup.candidates.map((c) => (
                <li key={c.contactId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span>
                    <span className="font-medium">{c.name}</span>
                    {c.email && <span className="ml-2 text-xs text-muted-foreground">{c.email}</span>}
                    {lookup.suggested?.contactId === c.contactId && <span className="ml-2 text-xs text-emerald-700">best match</span>}
                  </span>
                  <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => link(c)} aria-label={`Link to ${c.name}`}>
                    Link
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pending || !lookup} onClick={createNew}>
          <UserPlus className="h-3.5 w-3.5" /> Create new in Xero
        </Button>
        {onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
        {pending && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Working" />}
      </div>
      {message && <p role="status" className={message.ok ? "text-xs text-emerald-600" : "text-xs text-destructive"}>{message.text}</p>}
    </div>
  );
}
