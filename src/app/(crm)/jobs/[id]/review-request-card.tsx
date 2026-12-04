import Link from "next/link";
import { Star } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RecordActionButton } from "@/components/record-action-button";
import { getJobReviewStatus } from "@/services/review-request.service";
import { reviewSkipLabels } from "@/lib/review-math";
import { sendReviewRequestNowAction } from "./review-actions";

// Phase 4A, section 5 -- the completed job's Google review request: sent /
// clicked, and "Send review request now".

const d = (x: Date) => x.toLocaleDateString("en-GB");

export async function ReviewRequestCard({ jobId, canSend }: { jobId: string; canSend: boolean }): Promise<JSX.Element | null> {
  const st = await getJobReviewStatus(jobId);
  if (!st) return null;
  const rq = st.request;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Star className="h-4 w-4 text-brand-plum" aria-hidden /> Google review</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {rq ? (
          <>
            <p>
              Requested {d(rq.sentAt)} by {rq.channel === "BOTH" ? "email and text" : rq.channel === "EMAIL" ? "email" : "text"}
              {rq.byName ? <span className="text-muted-foreground"> · {rq.byName}</span> : null}
            </p>
            <p className={rq.clickedAt ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}>
              {rq.clickedAt ? `Link clicked ${d(rq.clickedAt)}` : "Link not clicked yet"}
            </p>
            {rq.reminderSentAt && <p className="text-muted-foreground">Reminder sent {d(rq.reminderSentAt)}</p>}
          </>
        ) : (
          <>
            <p className="text-muted-foreground">
              {st.autoBlock === "TOO_SOON" && st.dueDate
                ? `Not sent yet -- due ${d(new Date(`${st.dueDate}T12:00:00Z`))}.`
                : st.autoBlock
                  ? `Not sent automatically: ${reviewSkipLabels[st.autoBlock].toLowerCase()}.`
                  : "Not sent yet -- goes with the next daily run."}
            </p>
            {canSend && st.manualBlock === "NO_LINK" && (
              <p className="text-xs">
                <Link href="/settings/reviews" className="text-primary underline">Add your review link</Link> to send requests.
              </p>
            )}
            {canSend && st.manualBlock && st.manualBlock !== "NO_LINK" && st.manualBlock !== "ALREADY_SENT" && (
              <p className="text-xs text-muted-foreground">Can&apos;t send: {reviewSkipLabels[st.manualBlock].toLowerCase()}.</p>
            )}
            {canSend && !st.manualBlock && (
              <RecordActionButton
                label="Send review request now"
                pendingLabel="Sending…"
                confirmMessage={`Send the Google review request now by ${st.channels.email && st.channels.sms ? "email and text" : st.channels.email ? "email" : "text"}?`}
                action={sendReviewRequestNowAction.bind(null, jobId)}
              />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
