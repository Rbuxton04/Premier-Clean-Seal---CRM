"use server";

import { revalidatePath } from "next/cache";
import { completionFormSchema, type CompletionInput } from "@/validators/completion";
import { finishJob } from "@/services/completion.service";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole, hasRole } from "@/lib/permissions";
import { isUserAssignedToJob } from "@/services/booking.service";
import { validateLabourRows } from "@/services/labour.service";
import { writeAudit, actorContext } from "@/lib/audit";

export type FinishJobActionResult = { ok: true; jobId: string } | { ok: false; message: string };

export async function finishJobAction(jobId: string, input: CompletionInput): Promise<FinishJobActionResult> {
  const parsed = completionFormSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the form and try again." };
  }
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in." };
  // Phase 3: a pure TECHNICIAN can only complete a job they are assigned to (lead or booked on any day).
  if (hasRole(user, "TECHNICIAN") && !hasAnyRole(user, ["ADMIN", "OFFICE"]) && !(await isUserAssignedToJob(jobId, user.id))) {
    return { ok: false, message: "You can only complete jobs you are booked on." };
  }
  const labourError = validateLabourRows(parsed.data.labour ?? []);
  if (labourError) return { ok: false, message: labourError };

  await finishJob(jobId, parsed.data, user.id);

  if (parsed.data.labour?.length) {
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "CREATE", resource: "job.labour", resourceId: jobId, after: { rows: parsed.data.labour }, ip });
  }

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/invoices");
  revalidatePath("/warranties");
  revalidatePath("/dashboard");
  revalidatePath("/my-day");

  return { ok: true, jobId };
}
