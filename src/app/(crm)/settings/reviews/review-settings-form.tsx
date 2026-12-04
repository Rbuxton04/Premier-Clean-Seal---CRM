"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { isValidReviewLink, REVIEW_PLACEHOLDERS } from "@/lib/review-math";
import { saveReviewSettingsAction, sendReviewTestAction } from "./actions";

// Phase 4A, section 5 -- the review link, which sectors get asked, when,
// and the wording. Everything starts off.

export type ReviewFormValues = {
  reviewLink: string;
  delayDays: number;
  emailSubject: string;
  emailBody: string;
  smsBody: string;
  reminderEnabled: boolean;
  domestic: boolean;
  commercial: boolean;
};

type Msg = { ok: boolean; text: string } | null;

export function ReviewSettingsForm({ initial, smsConfigured, emailConfigured, enabledAt }: { initial: ReviewFormValues; smsConfigured: boolean; emailConfigured: boolean; enabledAt: { DOMESTIC: string | null; COMMERCIAL: string | null } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<Msg>(null);
  const [testMsg, setTestMsg] = useState<Msg>(null);
  const set = (patch: Partial<ReviewFormValues>) => setV({ ...v, ...patch });
  const linkOk = !v.reviewLink.trim() || isValidReviewLink(v.reviewLink);

  return (
    <form
      className="max-w-3xl space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        start(async () => {
          const r = await saveReviewSettingsAction({ ...v, smsBody: v.smsBody || null });
          setMsg({ ok: r.ok, text: r.message });
          if (r.ok) router.refresh();
        });
      }}
    >
      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="font-medium">Your review link</h2>
        <label className="text-xs font-medium" htmlFor="rv-link">Google review link</label>
        <Input id="rv-link" type="url" inputMode="url" value={v.reviewLink} onChange={(e) => set({ reviewLink: e.target.value })} placeholder="https://g.page/r/.../review" aria-invalid={!linkOk} aria-describedby="rv-link-help" />
        <p id="rv-link-help" className={linkOk ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>
          {linkOk ? "In Google Business Profile, choose \"Ask for reviews\" and copy the link. Customers go straight there -- nothing in between." : "Enter the full link, starting https://"}
        </p>
        {v.reviewLink && linkOk && (
          <a href={v.reviewLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
            Open it to check <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="font-medium">Who gets asked, and when</h2>
        <div className="space-y-2">
          {(["domestic", "commercial"] as const).map((k) => {
            const sector = k === "domestic" ? "DOMESTIC" : "COMMERCIAL";
            return (
              <label key={k} className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={v[k]} onChange={(e) => set({ [k]: e.target.checked } as Partial<ReviewFormValues>)} className="mt-0.5 h-4 w-4 rounded border-input accent-[#3C2263]" />
                <span>
                  Ask {k} customers for a review after a completed job
                  {initial[k] && enabledAt[sector] && <span className="block text-xs text-muted-foreground">On since {new Date(enabledAt[sector]!).toLocaleDateString("en-GB")} -- jobs completed before then aren&apos;t asked.</span>}
                  {!initial[k] && <span className="block text-xs text-muted-foreground">When switched on, only jobs completed from then on are asked.</span>}
                </span>
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="rv-delay">Send</label>
          <Input id="rv-delay" type="number" inputMode="numeric" min={0} max={60} value={v.delayDays} onChange={(e) => set({ delayDays: Number(e.target.value) })} className="h-8 w-20" />
          <span>days after the job is completed</span>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={v.reminderEnabled} onChange={(e) => set({ reminderEnabled: e.target.checked })} className="mt-0.5 h-4 w-4 rounded border-input accent-[#3C2263]" />
          <span>Send one reminder 7 days later if the link hasn&apos;t been clicked</span>
        </label>
        <p className="text-xs text-muted-foreground">
          One request per job, and never more than one to the same customer in 12 months. Customers who have unsubscribed (or texted STOP, for texts) aren&apos;t asked.
          Everyone eligible is asked the same way -- there&apos;s no &quot;how did we do?&quot; filter first, which Google doesn&apos;t allow.
        </p>
      </section>

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="font-medium">Wording</h2>
        <div>
          <label className="text-xs font-medium" htmlFor="rv-subject">Email subject</label>
          <Input id="rv-subject" value={v.emailSubject} onChange={(e) => set({ emailSubject: e.target.value })} maxLength={200} />
        </div>
        <div>
          <label className="text-xs font-medium" htmlFor="rv-body">Email message</label>
          <Textarea id="rv-body" rows={7} value={v.emailBody} onChange={(e) => set({ emailBody: e.target.value })} maxLength={4000} />
          <p className="text-xs text-muted-foreground">An unsubscribe link is added at the bottom.</p>
        </div>
        <div>
          <label className="text-xs font-medium" htmlFor="rv-sms">Text message (optional)</label>
          <Textarea id="rv-sms" rows={3} value={v.smsBody} onChange={(e) => set({ smsBody: e.target.value })} maxLength={320} placeholder="Leave empty to send email only" />
          <p className="text-xs text-muted-foreground">
            {smsConfigured ? "Sent as well as the email when the customer has a UK mobile number." : "Texts need Twilio set up (TWILIO_* settings) -- until then only emails are sent."} {v.smsBody.length}/320
          </p>
        </div>
        <p className="text-xs text-muted-foreground">Placeholders: {REVIEW_PLACEHOLDERS.map((p) => `{${p}}`).join(" ")}</p>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !linkOk}>{pending ? "Saving…" : "Save"}</Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending || !initial.reviewLink || !emailConfigured}
          onClick={() => {
            setTestMsg(null);
            start(async () => {
              const r = await sendReviewTestAction();
              setTestMsg({ ok: r.ok, text: r.message });
            });
          }}
          title={!emailConfigured ? "Email isn't set up yet" : !initial.reviewLink ? "Save a review link first" : "Sends the saved email to you"}
        >
          Send a test to me
        </Button>
        {msg && <p role="status" className={msg.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>{msg.text}</p>}
        {testMsg && <p role="status" className={testMsg.ok ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-destructive"}>{testMsg.text}</p>}
      </div>
    </form>
  );
}
