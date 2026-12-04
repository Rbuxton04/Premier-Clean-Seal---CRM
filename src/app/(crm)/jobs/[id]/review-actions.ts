"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { sendReviewRequestNow } from "@/services/review-request.service";
import type { RecordActionResult } from "@/components/record-action-button";

/** Phase 4A, section 5 -- "Send review request now" (Admin/Office). Once per job, never to an unsubscribed customer. */
export async function sendReviewRequestNowAction(jobId: string): Promise<RecordActionResult> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) return { ok: false, message: "Only Admin or Office can send review requests." };
  const r = await sendReviewRequestNow(jobId, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "SEND", resource: "job.reviewRequest", resourceId: jobId, after: { ok: r.ok, message: r.message }, ip });
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/marketing");
  return { ok: r.ok, message: r.message };
}
