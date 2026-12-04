import Link from "next/link";
import { CheckCircle2, Circle, CircleSlash, Clock, Mail, Phone, XCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getQuoteFollowUpView } from "@/services/quote-follow-up.service";
import { stopReasonLabels, quoteLostReasonLabels, type QuoteLostReason } from "@/lib/quote-follow-up-math";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { MarkLost, SendFollowUpNow, SnoozeFollowUps, type ManualPreview } from "./quote-follow-up-panel";

// Phase 4A, section 4 -- sent / viewed, the follow-up schedule and what has
// run, plus snooze, "Send follow-up now" and Mark as lost.

const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const stepName = (step: number, kind: string) => (kind === "CALL" ? "Call reminder" : step === 3 ? "Final email" : "Email");

export async function QuoteFollowUpCard({
  quoteId,
  status,
  lostReason,
  lostNote,
  canEdit,
  isAdmin,
}: {
  quoteId: string;
  status: string;
  lostReason: QuoteLostReason | null;
  lostNote: string | null;
  canEdit: boolean;
  isAdmin: boolean;
}): Promise<JSX.Element | null> {
  const view = await getQuoteFollowUpView(quoteId);
  if (!view) return null;
  const today = dateToUkWallTime(new Date()).date;
  const live = !view.stop || view.stop === "SNOOZED";
  const canMarkLost = canEdit && status !== "APPROVED" && status !== "DRAFT";
  const preview: ManualPreview | null = view.manual
    ? "callTitle" in view.manual.preview
      ? { step: view.manual.step.step, kind: "CALL", enabled: view.manual.step.enabled, callTitle: view.manual.preview.callTitle }
      : { step: view.manual.step.step, kind: "EMAIL", enabled: view.manual.step.enabled, to: view.manual.preview.to, subject: view.manual.preview.subject, body: view.manual.preview.body }
    : null;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base">Follow-up</CardTitle>
        {isAdmin && <Link href="/settings/quote-follow-ups" className="text-xs text-primary hover:underline">Follow-up settings</Link>}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Sent</dt>
            <dd>{view.sentAt ? view.sentAt.toLocaleDateString("en-GB") : "Not sent yet"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Viewed</dt>
            <dd>{view.viewedDaysAgo == null ? (view.sentAt ? "Not opened yet" : "—") : view.viewedDaysAgo === 0 ? "Viewed today" : `Viewed ${view.viewedDaysAgo} day${view.viewedDaysAgo === 1 ? "" : "s"} ago`}</dd>
          </div>
          {status === "REJECTED" && (
            <div>
              <dt className="text-xs text-muted-foreground">Lost because</dt>
              <dd>{lostReason ? quoteLostReasonLabels[lostReason] : "Not recorded"}{lostNote ? <span className="block text-xs text-muted-foreground">{lostNote}</span> : null}</dd>
            </div>
          )}
        </dl>

        {view.sentAt && (
          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Schedule</p>
            {view.beforeFeature && <p className="mb-2 text-xs text-muted-foreground">Sent before automatic follow-ups were switched on, so nothing runs by itself -- use the button below if you want to chase it.</p>}
            {view.stop && view.stop !== "NOT_SENT" && (
              <p className="mb-2 text-xs text-muted-foreground">
                {view.stop === "SNOOZED" && view.snoozedUntil ? `Snoozed until ${fmt(view.snoozedUntil)}.` : `Stopped: ${stopReasonLabels[view.stop]}.`}
              </p>
            )}
            <ol className="space-y-1.5">
              {view.plan.map((p) => {
                const log = view.logs.find((l) => l.step === p.step.step);
                const Icon = p.step.kind === "CALL" ? Phone : Mail;
                return (
                  <li key={p.step.step} className="flex items-start gap-2">
                    {p.state === "DONE" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> : log?.error ? <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden /> : p.state === "OFF" || p.state === "BLOCKED" ? <CircleSlash className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> : p.state === "DUE" ? <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
                    <span>
                      <Icon className="mr-1 inline h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                      Step {p.step.step} · {stepName(p.step.step, p.step.kind)} · +{p.step.offsetDays} working days{p.dueDate ? ` (${fmt(p.dueDate)})` : ""}
                      <span className="block text-xs text-muted-foreground">
                        {p.state === "DONE" && log ? `Done ${log.ranAt.toLocaleDateString("en-GB")}${log.byName ? ` · ${log.byName}` : ""}` : null}
                        {p.state !== "DONE" && log?.error ? `Failed ${log.ranAt.toLocaleDateString("en-GB")}: ${log.error} -- will retry` : null}
                        {p.state === "OFF" && !log?.error ? "Switched off" : null}
                        {p.state === "BLOCKED" ? (p.blockReason === "UNSUBSCRIBED" ? "Won't send -- customer unsubscribed" : "Won't send -- no email address") : null}
                        {p.state === "DUE" && !log?.error ? (live && !view.beforeFeature ? "Due -- runs with the next daily run" : "Due") : null}
                        {p.state === "UPCOMING" ? "Upcoming" : null}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {canEdit && (
          <div className="flex flex-col gap-3 border-t pt-3">
            {preview && <SendFollowUpNow quoteId={quoteId} preview={preview} emailConfigured={view.emailConfigured} />}
            {view.sentAt && live && <SnoozeFollowUps quoteId={quoteId} snoozedUntil={view.snoozedUntil} today={today} />}
            {canMarkLost && <MarkLost quoteId={quoteId} current={{ reason: lostReason, note: lostNote, isLost: status === "REJECTED" }} />}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
