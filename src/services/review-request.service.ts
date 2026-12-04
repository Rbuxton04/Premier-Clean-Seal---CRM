import { randomBytes } from "crypto";
import type { Prisma, Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { appUrl } from "@/lib/url";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { isEmailConfigured, sendMarketingEmail } from "@/lib/messaging/email";
import { isSmsConfigured, sendSms } from "@/lib/messaging/sms";
import {
  channelLabel,
  defaultReviewEmailBody,
  defaultReviewEmailSubject,
  defaultReviewSmsBody,
  reminderDue,
  renderReviewTemplate,
  reviewChannels,
  reviewEligibility,
  reviewStats,
  type ReviewChannels,
  type ReviewSkipReason,
  type ReviewStatRow,
} from "@/lib/review-math";
import { getAllSectorDefaults } from "@/services/sector-defaults.service";
import { getOrCreateMarketingToken } from "@/services/marketing.service";

// Phase 4A, section 5 -- Google review requests. The daily cron
// (POST /api/cron/review-requests, after quote-follow-ups) and "Send review
// request now" on the job page both send through sendRequest(). Off until a
// sector is switched on in Settings -> Reviews. No rating filter: the link
// goes via /r/<token> (which records the click) straight to the review site.

export type ReviewSettings = {
  reviewLink: string | null;
  delayDays: number;
  emailSubject: string;
  emailBody: string;
  smsBody: string | null;
  reminderEnabled: boolean;
  sectors: Record<Sector, { enabled: boolean; enabledAt: Date | null }>;
};

export async function getReviewSettings(): Promise<ReviewSettings> {
  const [org, sd] = await Promise.all([
    db.organisation.findUniqueOrThrow({
      where: { id: ORG_ID },
      select: { reviewLink: true, reviewDelayDays: true, reviewEmailSubject: true, reviewEmailBody: true, reviewSmsBody: true, reviewReminderEnabled: true },
    }),
    getAllSectorDefaults(),
  ]);
  return {
    reviewLink: org.reviewLink,
    delayDays: org.reviewDelayDays,
    emailSubject: org.reviewEmailSubject || defaultReviewEmailSubject,
    emailBody: org.reviewEmailBody || defaultReviewEmailBody,
    smsBody: org.reviewSmsBody || null,
    reminderEnabled: org.reviewReminderEnabled,
    sectors: {
      DOMESTIC: { enabled: sd.DOMESTIC.reviewRequestsEnabled, enabledAt: sd.DOMESTIC.reviewRequestsEnabledAt },
      COMMERCIAL: { enabled: sd.COMMERCIAL.reviewRequestsEnabled, enabledAt: sd.COMMERCIAL.reviewRequestsEnabledAt },
    },
  };
}

export type ReviewSettingsInput = {
  reviewLink: string | null;
  delayDays: number;
  emailSubject: string;
  emailBody: string;
  smsBody: string | null;
  reminderEnabled: boolean;
  domestic: boolean;
  commercial: boolean;
};

/** Switching a sector on (from off) stamps reviewRequestsEnabledAt = now, so only jobs completed from then on are asked. */
export async function saveReviewSettings(input: ReviewSettingsInput): Promise<void> {
  const before = await getReviewSettings();
  const now = new Date();
  await db.$transaction([
    db.organisation.update({
      where: { id: ORG_ID },
      data: {
        reviewLink: input.reviewLink,
        reviewDelayDays: input.delayDays,
        // Store null when the text is the built-in default, so improving the default later reaches owners who never edited it.
        reviewEmailSubject: input.emailSubject.trim() === defaultReviewEmailSubject ? null : input.emailSubject,
        reviewEmailBody: input.emailBody.trim() === defaultReviewEmailBody ? null : input.emailBody,
        reviewSmsBody: input.smsBody?.trim() ? input.smsBody : null,
        reviewReminderEnabled: input.reminderEnabled,
      },
    }),
    ...(["DOMESTIC", "COMMERCIAL"] as const).map((sector) => {
      const on = sector === "DOMESTIC" ? input.domestic : input.commercial;
      const wasOn = before.sectors[sector].enabled;
      return db.sectorDefaults.upsert({
        where: { organisationId_sector: { organisationId: ORG_ID, sector } },
        update: { reviewRequestsEnabled: on, ...(on && !wasOn ? { reviewRequestsEnabledAt: now } : {}) },
        create: { organisationId: ORG_ID, sector, invoiceDueDays: 14, reviewRequestsEnabled: on, reviewRequestsEnabledAt: on ? now : null },
      });
    }),
  ]);
}

function ukDate(d: Date): string {
  return dateToUkWallTime(d).date;
}

const jobSelect = {
  id: true, jobNumber: true, status: true, sector: true, deletedAt: true, actualEnd: true, updatedAt: true, customerId: true,
  customer: { select: { id: true, name: true, email: true, phone: true, unsubscribedAt: true, smsStoppedAt: true, deletedAt: true } },
  reviewRequest: { select: { id: true } },
} satisfies Prisma.JobSelect;
type JobRow = Prisma.JobGetPayload<{ select: typeof jobSelect }>;

function channelsFor(job: JobRow, s: ReviewSettings): ReviewChannels {
  return reviewChannels(
    { email: job.customer.email, phone: job.customer.phone, unsubscribed: Boolean(job.customer.unsubscribedAt), smsStopped: Boolean(job.customer.smsStoppedAt) },
    { configured: isSmsConfigured(), hasTemplate: Boolean(s.smsBody) }
  );
}

function completedAt(job: JobRow): Date | null {
  return job.status === "COMPLETED" ? job.actualEnd ?? job.updatedAt : null;
}

function emailHtml(body: string, unsubscribeUrl: string): string {
  const paragraphs = body
    .split("\n\n")
    .map((p) => `<p style="margin:0 0 14px;">${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br/>")}</p>`)
    .join("");
  return `<div style="font-family: Arial, Helvetica, sans-serif; max-width: 520px; margin: 0 auto; color:#2E333B; font-size:14px; line-height:1.6;">${paragraphs}
  <hr style="border:none; border-top:1px solid #E0E0E0; margin:24px 0;" />
  <p style="font-size:11px; color:#8A93A0;">Don't want emails like this? <a href="${unsubscribeUrl}" style="color:#3C2263;">Unsubscribe</a>.</p></div>`;
}

type SendOutcome = { ok: boolean; message: string; channel?: "EMAIL" | "SMS" | "BOTH" };

/** Sends the message on each channel; logs each that went. Returns which channels succeeded. */
async function deliver(job: JobRow, s: ReviewSettings, channels: ReviewChannels, token: string, isReminder: boolean, actorId: string | null): Promise<{ email: boolean; sms: boolean; errors: string[] }> {
  const link = `${appUrl()}/r/${token}`;
  const out = { email: false, sms: false, errors: [] as string[] };
  if (channels.email && job.customer.email) {
    try {
      if (!isEmailConfigured()) throw new Error("Email isn't set up (RESEND_API_KEY).");
      const subject = renderReviewTemplate(s.emailSubject, { name: job.customer.name, link });
      const body = renderReviewTemplate(s.emailBody, { name: job.customer.name, link });
      const unsub = `${appUrl()}/unsubscribe/${await getOrCreateMarketingToken(job.customerId)}`;
      await sendMarketingEmail({ to: job.customer.email, subject, html: emailHtml(body, unsub) });
      await db.communicationLog.create({ data: { customerId: job.customerId, direction: "OUTBOUND", channel: "EMAIL", subject, body, userId: actorId } });
      out.email = true;
    } catch (err) {
      out.errors.push(`Email: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (channels.sms && job.customer.phone && s.smsBody) {
    try {
      const body = renderReviewTemplate(s.smsBody, { name: job.customer.name, link });
      await sendSms({ to: job.customer.phone, body });
      await db.communicationLog.create({ data: { customerId: job.customerId, direction: "OUTBOUND", channel: "SMS", body, userId: actorId } });
      out.sms = true;
    } catch (err) {
      out.errors.push(`SMS: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (out.email || out.sms) {
    const via = out.email && out.sms ? "email and text" : out.email ? "email" : "text";
    await db.timelineEvent.create({
      data: { customerId: job.customerId, jobId: job.id, type: "REVIEW_REQUESTED", title: `${isReminder ? "Review reminder" : "Google review request"} sent by ${via} for job ${job.jobNumber}` },
    });
  }
  return out;
}

/** One request for one job. The ReviewRequest row (unique per job) is written first, so two runs can never both send; it's removed again if nothing went. */
async function sendRequest(job: JobRow, s: ReviewSettings, channels: ReviewChannels, actorId: string | null): Promise<SendOutcome> {
  const label = channelLabel(channels);
  if (!label) return { ok: false, message: "No way to reach this customer." };
  const token = randomBytes(18).toString("hex");
  let id: string;
  try {
    id = (await db.reviewRequest.create({ data: { organisationId: ORG_ID, jobId: job.id, customerId: job.customerId, channel: label, token, sentById: actorId }, select: { id: true } })).id;
  } catch {
    return { ok: false, message: "A review request has already been sent for this job." };
  }
  const r = await deliver(job, s, channels, token, false, actorId);
  if (!r.email && !r.sms) {
    await db.reviewRequest.delete({ where: { id } });
    return { ok: false, message: r.errors.join(" ") || "Nothing could be sent." };
  }
  const sent = channelLabel({ email: r.email, sms: r.sms })!;
  if (sent !== label) await db.reviewRequest.update({ where: { id }, data: { channel: sent } });
  return { ok: true, message: `Sent by ${sent === "BOTH" ? "email and text" : sent === "EMAIL" ? "email" : "text"}${r.errors.length ? ` (${r.errors.join(" ")})` : ""}`, channel: sent };
}

export type ReviewRunResult = { checked: number; sent: number; reminders: number; skipped: number; errors: number; noLink?: boolean };

export async function runReviewRequests(now = new Date()): Promise<ReviewRunResult> {
  const s = await getReviewSettings();
  const result: ReviewRunResult = { checked: 0, sent: 0, reminders: 0, skipped: 0, errors: 0 };
  if (!s.reviewLink) return { ...result, noLink: true };
  const enabled = (["DOMESTIC", "COMMERCIAL"] as const).filter((x) => s.sectors[x].enabled && s.sectors[x].enabledAt);
  const today = ukDate(now);

  if (enabled.length) {
    const jobs = await db.job.findMany({
      where: {
        organisationId: ORG_ID, status: "COMPLETED", deletedAt: null, reviewRequest: null, customer: { deletedAt: null },
        OR: enabled.map((sector) => ({ sector, OR: [{ actualEnd: { gte: s.sectors[sector].enabledAt! } }, { actualEnd: null, updatedAt: { gte: s.sectors[sector].enabledAt! } }] })),
      },
      select: jobSelect,
      orderBy: { actualEnd: "asc" },
    });
    result.checked = jobs.length;
    const customerIds = Array.from(new Set(jobs.map((j) => j.customerId)));
    const last = customerIds.length
      ? await db.reviewRequest.groupBy({ by: ["customerId"], where: { customerId: { in: customerIds } }, _max: { sentAt: true } })
      : [];
    const lastByCustomer = new Map(last.map((l) => [l.customerId, l._max.sentAt ? ukDate(l._max.sentAt) : null]));
    for (const job of jobs) {
      const done = completedAt(job);
      const skip = reviewEligibility(
        {
          jobStatus: job.status, jobDeleted: Boolean(job.deletedAt), completedDate: done ? ukDate(done) : null, completedAt: done,
          sectorEnabledAt: s.sectors[job.sector].enabled ? s.sectors[job.sector].enabledAt : null, customerDeleted: Boolean(job.customer.deletedAt),
          channels: channelsFor(job, s), alreadyRequested: Boolean(job.reviewRequest), lastRequestToCustomer: lastByCustomer.get(job.customerId) ?? null,
        },
        today,
        s.delayDays
      );
      if (skip) {
        result.skipped++;
        continue;
      }
      const r = await sendRequest(job, s, channelsFor(job, s), null);
      if (r.ok) {
        result.sent++;
        lastByCustomer.set(job.customerId, today); // two jobs for one customer on the same day -> one request
      } else result.errors++;
    }
  }

  // The single reminder after 7 days, if switched on and not clicked.
  if (s.reminderEnabled) {
    const since = new Date(now.getTime() - 30 * 86_400_000);
    const open = await db.reviewRequest.findMany({
      where: { organisationId: ORG_ID, clickedAt: null, reminderSentAt: null, sentAt: { gte: since } },
      select: { id: true, sentAt: true, token: true, job: { select: jobSelect } },
    });
    for (const rq of open) {
      if (!s.sectors[rq.job.sector].enabled) continue;
      const channels = channelsFor(rq.job, s);
      if (!reminderDue({ sentDate: ukDate(rq.sentAt), clicked: false, reminded: false }, today, true, Boolean(channelLabel(channels)))) continue;
      const claimed = await db.reviewRequest.updateMany({ where: { id: rq.id, reminderSentAt: null }, data: { reminderSentAt: now } });
      if (!claimed.count) continue;
      const d = await deliver(rq.job, s, channels, rq.token, true, null);
      if (d.email || d.sms) result.reminders++;
      else {
        await db.reviewRequest.update({ where: { id: rq.id }, data: { reminderSentAt: null } });
        result.errors++;
      }
    }
  }
  return result;
}

export type JobReviewStatus = {
  request: { sentAt: Date; clickedAt: Date | null; reminderSentAt: Date | null; channel: string; byName: string | null } | null;
  /** Why the button can't send, or null if it can. */
  manualBlock: ReviewSkipReason | "NO_LINK" | null;
  /** Why the daily run hasn't / won't send (informational). */
  autoBlock: ReviewSkipReason | null;
  channels: ReviewChannels;
  dueDate: string | null;
};

export async function getJobReviewStatus(jobId: string): Promise<JobReviewStatus | null> {
  const job = await db.job.findFirst({ where: { id: jobId, organisationId: ORG_ID }, select: jobSelect });
  if (!job) return null;
  const [s, rq, lastToCustomer] = await Promise.all([
    getReviewSettings(),
    db.reviewRequest.findUnique({ where: { jobId }, select: { sentAt: true, clickedAt: true, reminderSentAt: true, channel: true, sentById: true } }),
    db.reviewRequest.findFirst({ where: { customerId: job.customerId, jobId: { not: jobId } }, orderBy: { sentAt: "desc" }, select: { sentAt: true } }),
  ]);
  const byName = rq?.sentById ? (await db.user.findUnique({ where: { id: rq.sentById }, select: { name: true } }))?.name ?? null : rq ? "Automatic" : null;
  const done = completedAt(job);
  const channels = channelsFor(job, s);
  const candidate = {
    jobStatus: job.status, jobDeleted: Boolean(job.deletedAt), completedDate: done ? ukDate(done) : null, completedAt: done,
    sectorEnabledAt: s.sectors[job.sector].enabled ? s.sectors[job.sector].enabledAt : null, customerDeleted: Boolean(job.customer.deletedAt),
    channels, alreadyRequested: Boolean(rq), lastRequestToCustomer: lastToCustomer ? ukDate(lastToCustomer.sentAt) : null,
  };
  const today = ukDate(new Date());
  const manual = reviewEligibility(candidate, today, s.delayDays, true);
  const due = done ? new Date(new Date(`${ukDate(done)}T12:00:00Z`).getTime() + s.delayDays * 86_400_000).toISOString().slice(0, 10) : null;
  return {
    request: rq ? { sentAt: rq.sentAt, clickedAt: rq.clickedAt, reminderSentAt: rq.reminderSentAt, channel: rq.channel, byName } : null,
    manualBlock: !s.reviewLink ? "NO_LINK" : manual,
    autoBlock: reviewEligibility(candidate, today, s.delayDays),
    channels,
    dueDate: due,
  };
}

export async function sendReviewRequestNow(jobId: string, actorId: string): Promise<SendOutcome> {
  const job = await db.job.findFirst({ where: { id: jobId, organisationId: ORG_ID }, select: jobSelect });
  if (!job) return { ok: false, message: "Job not found." };
  const s = await getReviewSettings();
  if (!s.reviewLink) return { ok: false, message: "Add your Google review link in Settings -> Reviews first." };
  const done = completedAt(job);
  const channels = channelsFor(job, s);
  const block = reviewEligibility(
    { jobStatus: job.status, jobDeleted: Boolean(job.deletedAt), completedDate: done ? ukDate(done) : null, completedAt: done, sectorEnabledAt: null, customerDeleted: Boolean(job.customer.deletedAt), channels, alreadyRequested: Boolean(job.reviewRequest), lastRequestToCustomer: null },
    ukDate(new Date()),
    s.delayDays,
    true
  );
  if (block) return { ok: false, message: block === "ALREADY_SENT" ? "A review request has already been sent for this job." : block === "NO_CONTACT" ? "This customer has no email (or usable mobile), or has unsubscribed." : "Only completed jobs can be sent a review request." };
  return sendRequest(job, s, channels, actorId);
}

/** /r/<token>: records the first click and returns where to send them. Null = unknown token or no link configured. */
export async function recordReviewClick(token: string): Promise<string | null> {
  const rq = await db.reviewRequest.findUnique({ where: { token }, select: { id: true, clickedAt: true } });
  const org = await db.organisation.findUnique({ where: { id: ORG_ID }, select: { reviewLink: true } });
  if (!rq || !org?.reviewLink) return org?.reviewLink ?? null;
  if (!rq.clickedAt) await db.reviewRequest.updateMany({ where: { id: rq.id, clickedAt: null }, data: { clickedAt: new Date() } });
  return org.reviewLink;
}

/** Settings "Send a test to me": the email exactly as a customer would get it, to the signed-in user, with a link that goes straight to the review page (no request is recorded). */
export async function sendReviewTestEmail(to: string, name: string): Promise<{ ok: boolean; message: string }> {
  const s = await getReviewSettings();
  if (!s.reviewLink) return { ok: false, message: "Save a review link first." };
  if (!isEmailConfigured()) return { ok: false, message: "Email isn't set up (RESEND_API_KEY)." };
  try {
    const subject = renderReviewTemplate(s.emailSubject, { name, link: s.reviewLink });
    const body = renderReviewTemplate(s.emailBody, { name, link: s.reviewLink });
    await sendMarketingEmail({ to, subject: `[Test] ${subject}`, html: emailHtml(body, `${appUrl()}/settings/reviews`) });
    return { ok: true, message: `Test sent to ${to}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Send failed." };
  }
}

/** Marketing page: last `days` days, by sector. */
export async function getReviewStats(days = 90): Promise<ReviewStatRow[]> {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db.reviewRequest.findMany({ where: { organisationId: ORG_ID, sentAt: { gte: since } }, select: { clickedAt: true, job: { select: { sector: true } } } });
  return reviewStats(rows.map((r) => ({ sector: r.job.sector, clicked: Boolean(r.clickedAt) })));
}
