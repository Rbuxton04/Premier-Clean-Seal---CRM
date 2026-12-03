"use server";

import { revalidatePath } from "next/cache";
import * as Booking from "@/services/booking.service";
import { addBookingSchema, addRunSchema, dayTimesSchema, moveBookingSchema, sameCrewSchema, setLeadSchema, shiftJobSchema } from "@/validators/booking";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";

// Phase 3, section 2 -- every booking change (job page Crew & days panel and
// the calendar). Booking the crew is an office job: Admin/Office only,
// checked here server-side whatever the UI showed. Warnings never block;
// they come back for the UI to show.

export type BookingActionResult = { ok: boolean; message: string; warnings: string[] };

async function guard(): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user) return "Please sign in.";
  if (!hasAnyRole(user, ["ADMIN", "OFFICE"])) return "Only Admin or Office can change the crew and days.";
  return null;
}

function revalidate(jobId?: string) {
  if (jobId) revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/calendar");
  revalidatePath("/map");
  revalidatePath("/my-day");
  revalidatePath("/dashboard");
}

async function audit(resourceId: string, after: Record<string, unknown>) {
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "job.booking", resourceId, after, ip });
}

function done(res: Booking.BookingChangeResult, okMessage: string): BookingActionResult {
  if (!res.ok) return { ok: false, message: res.message, warnings: [] };
  const extra = res.skipped ? ` (${res.skipped} already booked, skipped)` : "";
  return { ok: true, message: okMessage + extra, warnings: res.warnings };
}

function invalid(e: import("zod").ZodError): BookingActionResult {
  return { ok: false, message: e.errors[0]?.message ?? "Invalid input.", warnings: [] };
}

export async function addRunAction(input: { jobId: string; start: string; count: number; userIds: string[] }): Promise<BookingActionResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied, warnings: [] };
  const p = addRunSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const res = await Booking.addRun(p.data.jobId, p.data.start, p.data.count, p.data.userIds);
  if (res.ok) await audit(p.data.jobId, { addRun: { start: p.data.start, count: p.data.count, userIds: p.data.userIds } });
  revalidate(p.data.jobId);
  return done(res, p.data.count === 1 ? "Day added" : `${p.data.count} days added`);
}

export async function addBookingAction(input: { jobId: string; date: string; userId: string | null }): Promise<BookingActionResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied, warnings: [] };
  const p = addBookingSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const res = await Booking.addBookings(p.data.jobId, [{ date: p.data.date, userId: p.data.userId }]);
  if (res.ok && res.skipped) return { ok: false, message: "Already on this job that day.", warnings: [] };
  if (res.ok) await audit(p.data.jobId, { add: { date: p.data.date, userId: p.data.userId } });
  revalidate(p.data.jobId);
  return done(res, "Added");
}

export async function removeBookingAction(bookingId: string): Promise<BookingActionResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied, warnings: [] };
  const res = await Booking.removeBooking(bookingId);
  if (!res) return { ok: false, message: "Booking not found.", warnings: [] };
  await audit(res.jobId, { remove: bookingId });
  revalidate(res.jobId);
  return { ok: true, message: "Removed", warnings: [] };
}

/** Calendar drag: move one operative-day (or copy it with Alt/Option or the touch menu). */
export async function moveBookingAction(input: { bookingId: string; date: string; userId: string | null; copy?: boolean }): Promise<BookingActionResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied, warnings: [] };
  const p = moveBookingSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const res = p.data.copy
    ? await Booking.copyBooking(p.data.bookingId, p.data.date, p.data.userId)
    : await Booking.moveBooking(p.data.bookingId, p.data.date, p.data.userId);
  if (res.ok && res.jobId) await audit(res.jobId, { [p.data.copy ? "copy" : "move"]: { bookingId: p.data.bookingId, date: p.data.date, userId: p.data.userId } });
  revalidate(res.ok ? res.jobId : undefined);
  return done(res, p.data.copy ? "Copied" : "Moved");
}

export async function shiftJobAction(input: { jobId: string; days: number }): Promise<BookingActionResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied, warnings: [] };
  const p = shiftJobSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const res = await Booking.shiftJob(p.data.jobId, p.data.days);
  if (res.ok) await audit(p.data.jobId, { shiftWorkingDays: p.data.days });
  revalidate(p.data.jobId);
  const n = Math.abs(p.data.days);
  return done(res, `Moved ${n} working day${n === 1 ? "" : "s"} ${p.data.days > 0 ? "later" : "earlier"}`);
}

export async function sameCrewAction(input: { jobId: string; userIds: string[] }): Promise<BookingActionResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied, warnings: [] };
  const p = sameCrewSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const res = await Booking.setSameCrew(p.data.jobId, p.data.userIds);
  if (res.ok) await audit(p.data.jobId, { sameCrew: p.data.userIds });
  revalidate(p.data.jobId);
  return done(res, "Crew set for every day");
}

export async function setDayTimesAction(input: { jobId: string; date: string; startTime: string | null; endTime: string | null }): Promise<BookingActionResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied, warnings: [] };
  const p = dayTimesSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  await Booking.setDayTimes(p.data.jobId, p.data.date, p.data.startTime, p.data.endTime);
  await audit(p.data.jobId, { times: { date: p.data.date, startTime: p.data.startTime, endTime: p.data.endTime } });
  revalidate(p.data.jobId);
  return { ok: true, message: "Times saved", warnings: [] };
}

export async function setLeadAction(input: { jobId: string; userId: string }): Promise<BookingActionResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied, warnings: [] };
  const p = setLeadSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const res = await Booking.setLead(p.data.jobId, p.data.userId);
  if (res.ok) await audit(p.data.jobId, { lead: p.data.userId });
  revalidate(p.data.jobId);
  return done(res, "Lead set");
}

export async function unscheduleJobAction(jobId: string): Promise<BookingActionResult> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied, warnings: [] };
  await Booking.unscheduleJob(jobId);
  await audit(jobId, { unscheduled: true });
  revalidate(jobId);
  return { ok: true, message: "Moved back to unscheduled", warnings: [] };
}
