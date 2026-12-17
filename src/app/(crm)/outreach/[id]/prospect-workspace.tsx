"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Mail, Phone, Users, StickyNote, Copy, ExternalLink, Check, Trophy, XCircle, PauseCircle, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { StageMoveForm } from "@/components/outreach/stage-move-form";
import {
  activeStages, outcomeLabels, prospectStageLabels, stageMovePrompt, type Outcome, type ProspectStage, type RuleResult,
} from "@/lib/outreach-rules";
import { MAILTO_SAFE_LENGTH, mailtoHref, renderOutreachTemplate, type OutreachTemplate } from "@/lib/outreach-templates";
import { changeProspectStageAction, convertProspectToEnquiryAction, createOutreachFollowUpAction, logProspectActivityAction } from "../actions";

// Phase 4B -- the prospect page's working area: one-tap logging (Emailed /
// Called + outcome / Meeting / Note), what the rule suggests next, email
// templates (copy, or open in your own email -- never sent by the CRM),
// convert to enquiry, and the stage buttons (Won / Lost / Not now).

type Contact = { id: string; name: string; role: string | null; email: string | null; phone: string | null; isPrimary: boolean };

type LogResult = {
  rule: RuleResult;
  followUp: { id: string; dueDate: string; title: string } | null;
  appliedStage: ProspectStage | null;
  tryAgainDate: string | null;
  prospectName: string;
  contactName: string | null;
  what: string;
};

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const callOutcomeButtons: Array<{ outcome: Outcome | "VOICEMAIL"; label: string }> = [
  { outcome: "NO_ANSWER", label: "No answer" },
  { outcome: "VOICEMAIL", label: "Voicemail" },
  { outcome: "SPOKE", label: "Spoke" },
  { outcome: "INTERESTED", label: "Interested" },
  { outcome: "CALL_BACK", label: "Call back" },
  { outcome: "SEND_INFO", label: "Send info" },
  { outcome: "BOOKED_VISIT", label: "Booked a visit" },
  { outcome: "NOT_INTERESTED", label: "Not interested" },
];

export function ProspectWorkspace({
  prospect,
  contacts,
  templates,
  ownerName,
  customers,
  today,
  canUpdate,
  canConvert,
}: {
  prospect: { id: string; name: string; stage: ProspectStage; rooms: number | null; customerId: string | null; hasHotel: boolean };
  contacts: Contact[];
  templates: OutreachTemplate[];
  ownerName: string | null;
  customers: Array<{ id: string; name: string; company: string | null }>;
  today: string;
  canUpdate: boolean;
  canConvert: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [summary, setSummary] = useState("");
  const [contactId, setContactId] = useState(contacts[0]?.id ?? "");
  const [calling, setCalling] = useState(false);
  const [noting, setNoting] = useState(false);
  const [result, setResult] = useState<LogResult | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [moveTo, setMoveTo] = useState<ProspectStage | null>(null);
  const [callBackDate, setCallBackDate] = useState("");
  const [convertOpen, setConvertOpen] = useState(false);
  const [visitDate, setVisitDate] = useState("");
  const [description, setDescription] = useState(prospect.hasHotel ? `Bathroom resealing at ${prospect.name}` : `Work for ${prospect.name}`);
  const [templateKey, setTemplateKey] = useState("");
  const contact = contacts.find((c) => c.id === contactId) ?? null;

  const log = (kind: "EMAIL_SENT" | "CALL" | "VOICEMAIL" | "MEETING" | "NOTE", outcome: Outcome | null, what: string, summaryOverride?: string) => {
    setMsg(null);
    setResult(null);
    start(async () => {
      const r = await logProspectActivityAction(prospect.id, { kind, outcome, summary: (summaryOverride ?? summary) || null, contactId: contactId || null, occurredOn: null });
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      setSummary("");
      setCalling(false);
      setNoting(false);
      setResult({ rule: r.rule, followUp: r.followUp, appliedStage: r.appliedStage, tryAgainDate: r.tryAgainDate, prospectName: r.prospectName, contactName: r.contactName, what });
      if (r.rule.offers.includes("CREATE_ENQUIRY")) setConvertOpen(true);
      router.refresh();
    });
  };

  const addFollowUp = (kind: "CALL" | "EMAIL", dueDate: string, title: string) => {
    start(async () => {
      const r = await createOutreachFollowUpAction(prospect.id, { kind, dueDate, title });
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) {
        setResult((x) => (x ? { ...x, rule: { ...x.rule, offers: x.rule.offers.filter((o) => o !== "TRY_AGAIN"), followUp: x.rule.followUp && "askDate" in x.rule.followUp.when ? null : x.rule.followUp } } : x));
        router.refresh();
      }
    });
  };

  const quickMove = (to: ProspectStage) => {
    if (stageMovePrompt(to) === "NOT_NOW_DATE" || stageMovePrompt(to) === "LOST_REASON" || stageMovePrompt(to) === "LINK_CUSTOMER") return setMoveTo(to);
    start(async () => {
      const r = await changeProspectStageAction(prospect.id, { stage: to, notNowUntil: null, lostReason: null, customerId: null });
      setMsg({ ok: r.ok, text: r.ok ? `Moved to ${prospectStageLabels[to]}` : r.message });
      if (r.ok) {
        setResult((x) => (x ? { ...x, rule: { ...x.rule, suggestedStage: null } } : x));
        if (to === "SITE_VISIT") setConvertOpen(true);
        router.refresh();
      }
    });
  };

  const who = (r: LogResult) => (r.contactName ? `${r.contactName} at ${r.prospectName}` : r.prospectName);
  const tpl = templates.find((t) => t.key === templateKey) ?? null;
  const filled = useMemo(() => {
    if (!tpl) return null;
    const d = { contactName: contact?.name ?? null, prospectName: prospect.name, rooms: prospect.rooms, ownerName };
    return { subject: renderOutreachTemplate(tpl.subject, d), body: renderOutreachTemplate(tpl.body, d) };
  }, [tpl, contact, prospect.name, prospect.rooms, ownerName]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [copied, setCopied] = useState(false);
  const pickTemplate = (key: string) => {
    setTemplateKey(key);
    const t = templates.find((x) => x.key === key);
    if (!t) return;
    const d = { contactName: contact?.name ?? null, prospectName: prospect.name, rooms: prospect.rooms, ownerName };
    setSubject(renderOutreachTemplate(t.subject, d));
    setBody(renderOutreachTemplate(t.body, d));
    setCopied(false);
  };
  const href = filled ? mailtoHref(contact?.email ?? null, subject, body) : "";

  if (!canUpdate) return null;

  const big = "min-h-12 flex-1 basis-[calc(50%-0.25rem)] sm:basis-0 justify-center";
  return (
    <div className="space-y-4">
      <section aria-labelledby="log-h" className="space-y-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="log-h" className="text-sm font-semibold">Log what you did</h2>
          {contacts.length > 1 && (
            <label className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">With</span>
              <Select value={contactId} onChange={(e) => setContactId(e.target.value)} className="h-9 w-auto" aria-label="Contact">
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}{c.role ? ` (${c.role})` : ""}</option>)}
              </Select>
            </label>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" className={big} disabled={pending} onClick={() => log("EMAIL_SENT", null, "Email logged")}><Mail className="h-4 w-4" /> Emailed</Button>
          <Button type="button" className={big} variant={calling ? "default" : "outline"} disabled={pending} aria-expanded={calling} onClick={() => { setCalling(!calling); setNoting(false); }}><Phone className="h-4 w-4" /> Called</Button>
          <Button type="button" className={big} variant="outline" disabled={pending} onClick={() => log("MEETING", null, "Meeting logged")}><Users className="h-4 w-4" /> Meeting</Button>
          <Button type="button" className={big} variant={noting ? "default" : "outline"} disabled={pending} aria-expanded={noting} onClick={() => { setNoting(!noting); setCalling(false); }}><StickyNote className="h-4 w-4" /> Note</Button>
        </div>
        {calling && (
          <div className="space-y-2" role="group" aria-label="How did the call go?">
            <p className="text-xs text-muted-foreground">How did it go? One tap logs it.</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {callOutcomeButtons.map((b) => (
                <Button key={b.outcome} type="button" variant="outline" className="min-h-11" disabled={pending}
                  onClick={() => (b.outcome === "VOICEMAIL" ? log("VOICEMAIL", null, "Voicemail logged") : log("CALL", b.outcome as Outcome, `Call logged: ${outcomeLabels[b.outcome as Outcome].toLowerCase()}`))}>
                  {b.label}
                </Button>
              ))}
            </div>
          </div>
        )}
        <div>
          <label htmlFor="log-summary" className="text-xs font-medium">{noting ? "Note *" : "Summary (optional)"}</label>
          <Textarea id="log-summary" rows={noting ? 3 : 1} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={2000} placeholder={noting ? "What do you want to remember?" : "e.g. spoke to reception, GM back Monday"} />
        </div>
        {noting && <Button type="button" disabled={pending || !summary.trim()} onClick={() => log("NOTE", null, "Note added")}>Save note</Button>}
        {msg && <p role="status" className={msg.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>{msg.text}</p>}

        {result && (
          <div className="space-y-2 rounded-md border border-brand-plum/30 bg-brand-plum/5 p-3 text-sm" role="status" aria-live="polite">
            <p className="font-medium">{result.what}.</p>
            {result.followUp && <p>Follow-up set: <strong>{result.followUp.title}</strong> on {fmt(result.followUp.dueDate)}.</p>}
            {result.appliedStage && <p>Moved to <strong>{prospectStageLabels[result.appliedStage]}</strong>.</p>}
            {result.rule.suggestedStage && (
              <div className="flex flex-wrap items-center gap-2">
                <span>Move to {prospectStageLabels[result.rule.suggestedStage]}?</span>
                <Button type="button" size="sm" disabled={pending} onClick={() => quickMove(result.rule.suggestedStage!)}>Move</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setResult({ ...result, rule: { ...result.rule, suggestedStage: null } })}>Keep as {prospectStageLabels[prospect.stage]}</Button>
              </div>
            )}
            {result.rule.followUp && "askDate" in result.rule.followUp.when && (
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (callBackDate) addFollowUp("CALL", callBackDate, result.rule.followUp!.title); }}>
                <div>
                  <label htmlFor="cb-date" className="block text-xs font-medium">Call back on</label>
                  <Input id="cb-date" type="date" min={today} value={callBackDate} onChange={(e) => setCallBackDate(e.target.value)} required className="w-auto" />
                </div>
                <Button type="submit" size="sm" disabled={pending || !callBackDate}>Add call back</Button>
              </form>
            )}
            {result.rule.offers.includes("TRY_AGAIN") && result.tryAgainDate && (
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => addFollowUp("CALL", result.tryAgainDate!, `Call ${who(result)} — try again`)}>
                Try again in 2 working days ({fmt(result.tryAgainDate)})
              </Button>
            )}
            {(result.rule.offers.includes("MARK_LOST") || result.rule.offers.includes("MARK_NOT_NOW")) && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setMoveTo("NOT_NOW")}><PauseCircle className="h-4 w-4" /> Not now…</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setMoveTo("LOST")}><XCircle className="h-4 w-4" /> Mark lost…</Button>
              </div>
            )}
          </div>
        )}
      </section>

      {moveTo && (
        <StageMoveForm prospectId={prospect.id} to={moveTo} today={today} customers={customers} currentCustomerId={prospect.customerId}
          onCancel={() => setMoveTo(null)}
          onDone={(to) => { setMoveTo(null); setResult(null); setMsg({ ok: true, text: `Moved to ${prospectStageLabels[to]}` }); router.refresh(); }} />
      )}

      <section aria-labelledby="stage-h" className="space-y-2 rounded-lg border p-3">
        <h2 id="stage-h" className="text-sm font-semibold">Stage: {prospectStageLabels[prospect.stage]}</h2>
        <div className="flex flex-wrap gap-2">
          {(activeStages as readonly ProspectStage[]).filter((s) => s !== prospect.stage).map((s) => (
            <Button key={s} type="button" size="sm" variant="outline" disabled={pending} onClick={() => quickMove(s)}>{prospectStageLabels[s]}</Button>
          ))}
          {prospect.stage !== "WON" && <Button type="button" size="sm" variant="outline" onClick={() => setMoveTo("WON")}><Trophy className="h-4 w-4" /> Mark won</Button>}
          {prospect.stage !== "LOST" && <Button type="button" size="sm" variant="outline" onClick={() => setMoveTo("LOST")}><XCircle className="h-4 w-4" /> Mark lost</Button>}
          <Button type="button" size="sm" variant="outline" onClick={() => setMoveTo("NOT_NOW")}><PauseCircle className="h-4 w-4" /> Not now</Button>
        </div>
      </section>

      <section aria-labelledby="tpl-h" className="space-y-2 rounded-lg border p-3">
        <h2 id="tpl-h" className="text-sm font-semibold">Use a template</h2>
        <p className="text-xs text-muted-foreground">Fills in the names, then copy it or open it in your own email. The CRM doesn&apos;t send it.</p>
        <Select value={templateKey} onChange={(e) => pickTemplate(e.target.value)} aria-label="Template">
          <option value="">Choose a template…</option>
          {templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
        </Select>
        {filled && (
          <div className="space-y-2">
            {!contact?.email && <p className="text-xs text-amber-700 dark:text-amber-400">No work email for {contact ? contact.name : "this prospect"} — you&apos;ll need to add the address in your email app.</p>}
            <div>
              <label htmlFor="tpl-subject" className="text-xs font-medium">Subject</label>
              <Input id="tpl-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
            <div>
              <label htmlFor="tpl-body" className="text-xs font-medium">Message</label>
              <Textarea id="tpl-body" rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`${subject}\n\n${body}`);
                  setCopied(true);
                } catch {
                  setMsg({ ok: false, text: "Couldn't copy -- select the text and copy it by hand." });
                }
              }}>{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}</Button>
              <Button type="button" variant="outline" asChild>
                <a href={href} data-testid="open-in-email"><ExternalLink className="h-4 w-4" /> Open in email</a>
              </Button>
              <Button type="button" disabled={pending} onClick={() => { log("EMAIL_SENT", null, "Email logged", `Sent template: ${tpl!.name}`); setTemplateKey(""); }}>
                <Check className="h-4 w-4" /> I sent it
              </Button>
            </div>
            {href.length > MAILTO_SAFE_LENGTH && <p className="text-xs text-muted-foreground">This one is long — if your email app opens it cut short, use Copy instead.</p>}
          </div>
        )}
      </section>

      {canConvert && (
        <section id="convert" aria-labelledby="conv-h" className="space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="conv-h" className="text-sm font-semibold">Convert to enquiry</h2>
            {!convertOpen && <Button type="button" size="sm" variant="outline" onClick={() => setConvertOpen(true)}><Inbox className="h-4 w-4" /> Convert to enquiry</Button>}
          </div>
          {convertOpen && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                start(async () => {
                  const r = await convertProspectToEnquiryAction(prospect.id, { description, siteVisitDate: visitDate || null, contactId: contactId || null });
                  if (!r.ok) return setMsg({ ok: false, text: r.message });
                  router.push(`/enquiries/${r.id}`);
                });
              }}
            >
              <p className="text-xs text-muted-foreground">
                A commercial enquiry with source &quot;Our outreach&quot;, linked back here{prospect.customerId ? "" : " — a customer record is created from this prospect and its contact"}.
              </p>
              <div>
                <label htmlFor="conv-desc" className="text-xs font-medium">What is it for? *</label>
                <Textarea id="conv-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} required maxLength={4000} />
              </div>
              <div>
                <label htmlFor="conv-visit" className="text-xs font-medium">Site visit date (optional)</label>
                <Input id="conv-visit" type="date" value={visitDate} onChange={(e) => setVisitDate(e.target.value)} className="w-auto" />
              </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={pending || !description.trim()}>{pending ? "Creating…" : "Create enquiry"}</Button>
                <Button type="button" variant="ghost" onClick={() => setConvertOpen(false)}>Cancel</Button>
              </div>
            </form>
          )}
        </section>
      )}
      <p className="text-xs text-muted-foreground"><Link href="/follow-ups?source=OUTREACH" className="text-primary underline">All outreach follow-ups</Link></p>
    </div>
  );
}
