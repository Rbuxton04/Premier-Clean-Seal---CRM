"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { writeAudit, actorContext } from "@/lib/audit";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { hoursBetween } from "@/lib/labour-math";
import { finishMyDay, listMyDayLabour, startMyDay } from "@/services/labour.service";
import { isBookedOn } from "@/services/my-day.service";
import { isUserAssignedToJob } from "@/services/booking.service";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";

// Phase 3, section 5 -- My day Start / Finish (today only) and Add photo.
// Every action re-checks that the signed-in user is booked on the job today.

export type MyDayActionResult = { ok: boolean; message: string };

const jobIdSchema = z.string().min(1);
const manualHoursSchema = z.coerce.number().positive("Hours must be more than 0.").max(24, "At most 24 hours.").multipleOf(0.25, "Use quarter hours, e.g. 7.75.");

async function guardToday(jobId: string): Promise<{ userId: string; today: string } | string> {
  const user = await getCurrentUser();
  if (!user) return "Please sign in.";
  const today = dateToUkWallTime(new Date()).date;
  if (!(await isBookedOn(jobId, user.id, today))) return "You're not booked on this job today.";
  const job = await db.job.findFirst({ where: { id: jobId, organisationId: ORG_ID, deletedAt: null }, select: { status: true } });
  if (!job || job.status === "CANCELLED" || job.status === "COMPLETED") return "This job is closed.";
  return { userId: user.id, today };
}

function revalidate(jobId: string) {
  revalidatePath("/my-day");
  revalidatePath(`/jobs/${jobId}`);
}

export async function startDayAction(jobId: string): Promise<MyDayActionResult> {
  const id = jobIdSchema.safeParse(jobId);
  if (!id.success) return { ok: false, message: "Invalid job." };
  const g = await guardToday(id.data);
  if (typeof g === "string") return { ok: false, message: g };
  await startMyDay(id.data, g.userId, g.today, new Date());
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "job.labour", resourceId: id.data, after: { myDay: "start", date: g.today }, ip });
  revalidate(id.data);
  return { ok: true, message: "Started" };
}

/** Finish: hours from Start to now, or the hours typed in (a manual adjustment). */
export async function finishDayAction(jobId: string, manualHours?: string | number | null): Promise<MyDayActionResult> {
  const id = jobIdSchema.safeParse(jobId);
  if (!id.success) return { ok: false, message: "Invalid job." };
  const g = await guardToday(id.data);
  if (typeof g === "string") return { ok: false, message: g };
  const now = new Date();
  let hours: number;
  const manual = manualHours != null && String(manualHours).trim() !== "";
  if (manual) {
    const p = manualHoursSchema.safeParse(manualHours);
    if (!p.success) return { ok: false, message: p.error.errors[0]?.message ?? "Check the hours." };
    hours = p.data;
  } else {
    const row = (await listMyDayLabour(g.userId, g.today)).find((r) => r.jobId === id.data);
    if (!row?.startedAt) return { ok: false, message: "Press Start first, or type your hours." };
    hours = hoursBetween(row.startedAt, now);
    if (hours <= 0) return { ok: false, message: "Less than a quarter of an hour since Start -- type your hours instead." };
  }
  await finishMyDay(id.data, g.userId, g.today, hours, now, manual);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "job.labour", resourceId: id.data, after: { myDay: manual ? "manual" : "finish", date: g.today, hours }, ip });
  revalidate(id.data);
  return { ok: true, message: `Saved ${hours}h` };
}

const photoSchema = z.object({ url: z.string().min(1).max(1000), mimeType: z.string().regex(/^image\//), sizeBytes: z.coerce.number().int().nonnegative() });

/** Records a photo already uploaded through /api/uploads/presign (the completion wizard's path) against the job. */
export async function addJobPhotoAction(jobId: string, input: unknown): Promise<MyDayActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in." };
  const p = photoSchema.safeParse(input);
  if (!p.success) return { ok: false, message: "That upload didn't work." };
  if (!(await isUserAssignedToJob(jobId, user.id))) return { ok: false, message: "You're not on this job." };
  const job = await db.job.findFirst({ where: { id: jobId, organisationId: ORG_ID, deletedAt: null }, select: { customerId: true } });
  if (!job) return { ok: false, message: "Job not found." };
  await db.mediaFile.create({
    data: { organisationId: ORG_ID, jobId, customerId: job.customerId, kind: "PHOTO", category: "DURING", url: p.data.url, mimeType: p.data.mimeType, sizeBytes: p.data.sizeBytes },
  });
  revalidate(jobId);
  revalidatePath(`/gallery/${jobId}`);
  return { ok: true, message: "Photo added" };
}
