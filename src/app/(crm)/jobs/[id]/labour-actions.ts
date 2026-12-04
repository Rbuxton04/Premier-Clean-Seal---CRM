"use server";

import { revalidatePath } from "next/cache";
import { labourRowsSchema } from "@/validators/completion";
import { replaceJobLabour, validateLabourRows } from "@/services/labour.service";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";

export type EditLabourResult = { ok: boolean; message: string };

/** Phase 3, section 3 -- Edit labour on a completed job. Admin/Office only; audited with before and after. */
export async function editLabourAction(jobId: string, input: unknown): Promise<EditLabourResult> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE"])) return { ok: false, message: "Only Admin or Office can edit labour." };
  const parsed = labourRowsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the rows." };
  const rows = parsed.data.map((r) => ({ userId: r.userId, date: r.date, hours: Math.round(r.hours * 100) / 100, note: r.note || null, source: r.source }));
  const err = validateLabourRows(rows);
  if (err) return { ok: false, message: err };
  const exists = await db.job.count({ where: { id: jobId, organisationId: ORG_ID, deletedAt: null } });
  if (!exists) return { ok: false, message: "Job not found." };

  const { before, after } = await replaceJobLabour(jobId, rows, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "job.labour", resourceId: jobId, before: { rows: before }, after: { rows: after }, ip });
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/dashboard");
  revalidatePath("/insights");
  return { ok: true, message: "Labour saved" };
}
