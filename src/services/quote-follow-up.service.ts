import type { Prisma, QuoteFollowUpKind, Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { appUrl } from "@/lib/url";
import { formatGBP } from "@/lib/utils";
import { addWorkingDays, type IsoDate } from "@/lib/crew-capacity";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { isEmailConfigured, sendMarketingEmail } from "@/lib/messaging/email";
import {
  callFollowUpTitle,
  manualQuoteFollowUpStep,
  nextQuoteFollowUpStep,
  planQuoteFollowUps,
  quoteStopReason,
  renderQuoteTemplate,
  type QuoteFollowUpState,
  type QuoteFollowUpStep,
  type StepPlan,
  type StopReason,
} from "@/lib/quote-follow-up-math";
import { getCrewSettings } from "@/services/crew.service";
import { getAllSectorDefaults } from "@/services/sector-defaults.service";
import { createFollowUp } from "@/services/follow-up.service";
import { getOrCreateMarketingToken } from "@/services/marketing.service";

// Phase 4A, section 4 -- the quote follow-up run. Daily cron
// (POST /api/cron/quote-follow-ups, after invoice-chasers) and "Send
// follow-up now" on the quote page both come through runStep(). The rules
// themselves are pure, in src/lib/quote-follow-up-math.ts. Nothing reaches
// a customer unless the owner switched that email step on for the sector
// (Settings -> Quote follow-ups); step 1 only ever creates an internal call
// reminder.

const quoteSelect = {
  id: true, quoteNumber: true, status: true, total: true, sector: true, expiresAt: true, deletedAt: true, approvalToken: true,
  sentAt: true, sentById: true, viewedAt: true, followUpSnoozedUntil: true, customerId: true,
  customer: { select: { id: true, name: true, email: true, unsubscribedAt: true } },
  enquiry: { select: { stage: true, assignedToId: true } },
  followUpLogs: { select: { step: true, kind: true, ranAt: true, error: true, ranBy: true }, orderBy: { ranAt: "asc" as const } },
} satisfies Prisma.QuoteSelect;

type QuoteRow = Prisma.QuoteGetPayload<{ select: typeof quoteSelect }>;
type Pattern = Awaited<ReturnType<typeof getCrewSettings>>;

function ukDate(d: Date): IsoDate {
  return dateToUkWallTime(d).date;
}

function dateOnlyIso(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

function stateFor(q: QuoteRow, today: IsoDate): QuoteFollowUpState {
  const ok = q.followUpLogs.filter((l) => !l.error);
  return {
    status: q.status,
    deleted: Boolean(q.deletedAt),
    expired: Boolean(q.expiresAt && q.expiresAt < new Date()),
    enquiryRejected: q.enquiry?.stage === "REJECTED",
    sentDate: q.sentAt ? ukDate(q.sentAt) : null,
    snoozedUntil: q.followUpSnoozedUntil ? dateOnlyIso(q.followUpSnoozedUntil) : null,
    hasEmail: Boolean(q.customer.email),
    unsubscribed: Boolean(q.customer.unsubscribedAt),
    ranSteps: ok.map((l) => l.step),
    ranToday: ok.some((l) => ukDate(l.ranAt) === today),
  };
}

function dueDatesFor(q: QuoteRow, steps: QuoteFollowUpStep[], pattern: Pattern): Record<number, IsoDate | null> {
  const sent = q.sentAt ? ukDate(q.sentAt) : null;
  return Object.fromEntries(steps.map((s) => [s.step, sent ? addWorkingDays(sent, s.offsetDays, pattern) : null]));
}

/** Who gets the call reminder: whoever sent the quote, else the enquiry's owner, else the first active Admin. */
async function callAssignee(q: QuoteRow): Promise<string | null> {
  for (const id of [q.sentById, q.enquiry?.assignedToId]) {
    if (!id) continue;
    const u = await db.user.findFirst({ where: { id, organisationId: ORG_ID, active: true }, select: { id: true } });
    if (u) return u.id;
  }
  const admin = await db.user.findFirst({ where: { organisationId: ORG_ID, active: true, roles: { has: "ADMIN" } }, select: { id: true }, orderBy: { createdAt: "asc" } });
  return admin?.id ?? null;
}

async function senderName(q: QuoteRow): Promise<string> {
  if (q.sentById) {
    const u = await db.user.findUnique({ where: { id: q.sentById }, select: { name: true } });
    if (u?.name) return u.name;
  }
  const org = await db.organisation.findUnique({ where: { id: ORG_ID }, select: { name: true } });
  return org?.name ?? "Premier Clean & Seal";
}

export type RenderedEmail = { to: string; subject: string; body: string };

async function renderEmail(q: QuoteRow, step: QuoteFollowUpStep): Promise<RenderedEmail> {
  const merge: Record<string, string> = {
    name: q.customer.name,
    quoteNumber: q.quoteNumber,
    total: formatGBP(Number(q.total)),
    link: q.approvalToken ? `${appUrl()}/quote/${q.approvalToken}` : "(the quote link)",
    expiry: q.expiresAt ? q.expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "(no expiry date)",
    senderName: await senderName(q),
  };
  return { to: q.customer.email ?? "", subject: renderQuoteTemplate(step.subject, merge), body: renderQuoteTemplate(step.body, merge) };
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

/** Records a step as run (or failed). A failed row is overwritten by the retry; a successful row is never touched again. */
async function writeLog(client: Prisma.TransactionClient | typeof db, quoteId: string, step: QuoteFollowUpStep, ranBy: string, error: string | null): Promise<void> {
  await client.quoteFollowUpLog.upsert({
    where: { quoteId_step: { quoteId, step: step.step } },
    update: { ranAt: new Date(), error, ranBy, kind: step.kind as QuoteFollowUpKind },
    create: { quoteId, step: step.step, kind: step.kind as QuoteFollowUpKind, error, ranBy },
  });
}

export type StepResult = { ok: boolean; message: string };

/** Runs one step for one quote. `ranBy` is "cron" or the user id. Throws nothing: failures are logged on the step and returned. */
async function runStep(q: QuoteRow, step: QuoteFollowUpStep, ranBy: string, today: IsoDate): Promise<StepResult> {
  // Belt and braces against a double run (two crons, or cron + button):
  const done = await db.quoteFollowUpLog.findUnique({ where: { quoteId_step: { quoteId: q.id, step: step.step } }, select: { error: true } });
  if (done && !done.error) return { ok: false, message: "That step has already run." };

  if (step.kind === "CALL") {
    const assignee = await callAssignee(q);
    const title = callFollowUpTitle(q.customer.name, q.quoteNumber, formatGBP(Number(q.total)), q.viewedAt ? ukDate(q.viewedAt) : null, today);
    await db.$transaction(async (tx) => {
      await writeLog(tx, q.id, step, ranBy, null);
      await createFollowUp({ dueDate: today, kind: "CALL", title, assignedToId: assignee, quoteId: q.id, customerId: q.customerId, source: "QUOTE_CHASE" }, ranBy === "cron" ? null : ranBy, tx);
    });
    await db.timelineEvent.create({ data: { customerId: q.customerId, type: "QUOTE_FOLLOW_UP", title: `Call reminder added for quote ${q.quoteNumber}` } });
    return { ok: true, message: "Call reminder added to Follow-ups" };
  }

  try {
    if (!q.customer.email) throw new Error("No email on file.");
    if (q.customer.unsubscribedAt) throw new Error("Customer has unsubscribed.");
    if (!isEmailConfigured()) throw new Error("Email isn't set up (RESEND_API_KEY).");
    const email = await renderEmail(q, step);
    const token = await getOrCreateMarketingToken(q.customerId);
    await sendMarketingEmail({ to: email.to, subject: email.subject, html: emailHtml(email.body, `${appUrl()}/unsubscribe/${token}`) });
    await writeLog(db, q.id, step, ranBy, null);
    await db.communicationLog.create({ data: { customerId: q.customerId, direction: "OUTBOUND", channel: "EMAIL", subject: email.subject, body: email.body, userId: ranBy === "cron" ? null : ranBy } });
    await db.timelineEvent.create({ data: { customerId: q.customerId, type: "QUOTE_FOLLOW_UP", title: `Follow-up email ${step.step === 3 ? "(final) " : ""}sent for quote ${q.quoteNumber}` } });
    return { ok: true, message: `Email sent to ${email.to}` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await writeLog(db, q.id, step, ranBy, message.slice(0, 500));
    return { ok: false, message };
  }
}

export type QuoteFollowUpRunResult = { checked: number; calls: number; emails: number; skipped: number; errors: number };

/** The daily run. Only quotes first sent on/after Organisation.quoteFollowUpsFrom are considered. */
export async function runQuoteFollowUps(now = new Date()): Promise<QuoteFollowUpRunResult> {
  const org = await db.organisation.findUniqueOrThrow({ where: { id: ORG_ID }, select: { quoteFollowUpsFrom: true } });
  const [defaults, pattern] = await Promise.all([getAllSectorDefaults(), getCrewSettings()]);
  const today = ukDate(now);
  const quotes = await db.quote.findMany({
    where: {
      organisationId: ORG_ID, deletedAt: null, status: { in: ["SENT", "VIEWED"] }, sentAt: { gte: org.quoteFollowUpsFrom },
      customer: { deletedAt: null },
    },
    select: quoteSelect,
  });
  const result: QuoteFollowUpRunResult = { checked: quotes.length, calls: 0, emails: 0, skipped: 0, errors: 0 };
  for (const q of quotes) {
    const steps = defaults[q.sector].quoteFollowUpSteps;
    const step = nextQuoteFollowUpStep(stateFor(q, today), steps, dueDatesFor(q, steps, pattern), today);
    if (!step) {
      result.skipped++;
      continue;
    }
    const r = await runStep(q, step, "cron", today).catch((err) => ({ ok: false, message: String(err) }));
    if (!r.ok) result.errors++;
    else if (step.kind === "CALL") result.calls++;
    else result.emails++;
  }
  return result;
}

export type QuoteFollowUpView = {
  sentAt: Date | null;
  viewedAt: Date | null;
  viewedDaysAgo: number | null;
  snoozedUntil: IsoDate | null;
  stop: StopReason | null;
  /** True when the quote was sent before automatic follow-ups were switched on (they don't apply to it). */
  beforeFeature: boolean;
  plan: StepPlan[];
  logs: Array<{ step: number; kind: QuoteFollowUpKind; ranAt: Date; error: string | null; byName: string | null }>;
  /** What "Send follow-up now" would do, or null if nothing is available. */
  manual: { step: QuoteFollowUpStep; preview: RenderedEmail | { callTitle: string } } | null;
  emailConfigured: boolean;
};

export async function getQuoteFollowUpView(quoteId: string): Promise<QuoteFollowUpView | null> {
  const q = await db.quote.findFirst({ where: { id: quoteId, organisationId: ORG_ID }, select: quoteSelect });
  if (!q) return null;
  const [defaults, pattern, org] = await Promise.all([
    getAllSectorDefaults(),
    getCrewSettings(),
    db.organisation.findUniqueOrThrow({ where: { id: ORG_ID }, select: { quoteFollowUpsFrom: true } }),
  ]);
  const today = ukDate(new Date());
  const steps = defaults[q.sector].quoteFollowUpSteps;
  const state = stateFor(q, today);
  const userIds = Array.from(new Set(q.followUpLogs.map((l) => l.ranBy).filter((x): x is string => Boolean(x && x !== "cron"))));
  const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const manualStep = manualQuoteFollowUpStep(state, steps);
  let manual: QuoteFollowUpView["manual"] = null;
  if (manualStep) {
    manual = manualStep.kind === "EMAIL"
      ? { step: manualStep, preview: await renderEmail(q, manualStep) }
      : { step: manualStep, preview: { callTitle: callFollowUpTitle(q.customer.name, q.quoteNumber, formatGBP(Number(q.total)), q.viewedAt ? ukDate(q.viewedAt) : null, today) } };
  }
  const viewedDate = q.viewedAt ? ukDate(q.viewedAt) : null;
  return {
    sentAt: q.sentAt,
    viewedAt: q.viewedAt,
    viewedDaysAgo: viewedDate ? Math.max(0, Math.round((Date.parse(today) - Date.parse(viewedDate)) / 86_400_000)) : null,
    snoozedUntil: state.snoozedUntil,
    stop: quoteStopReason({ ...state, ranToday: false }, today),
    beforeFeature: Boolean(q.sentAt && q.sentAt < org.quoteFollowUpsFrom),
    plan: planQuoteFollowUps(state, steps, dueDatesFor(q, steps, pattern), today),
    logs: q.followUpLogs.map((l) => ({ step: l.step, kind: l.kind, ranAt: l.ranAt, error: l.error, byName: l.ranBy === "cron" ? "Automatic" : users.find((u) => u.id === l.ranBy)?.name ?? null })),
    manual,
    emailConfigured: isEmailConfigured(),
  };
}

/** "Send follow-up now": runs the next unrun step straight away (date, snooze and one-a-day rules don't apply to an explicit staff action). */
export async function sendQuoteFollowUpNow(quoteId: string, actorId: string, expectedStep: number): Promise<StepResult> {
  const q = await db.quote.findFirst({ where: { id: quoteId, organisationId: ORG_ID }, select: quoteSelect });
  if (!q) return { ok: false, message: "Quote not found." };
  const defaults = await getAllSectorDefaults();
  const today = ukDate(new Date());
  const step = manualQuoteFollowUpStep(stateFor(q, today), defaults[q.sector].quoteFollowUpSteps);
  if (!step) return { ok: false, message: "There's no follow-up to send for this quote." };
  if (step.step !== expectedStep) return { ok: false, message: "The next step changed since you opened the preview -- check it and try again." };
  return runStep(q, step, actorId, today);
}

export async function snoozeQuoteFollowUps(quoteId: string, until: IsoDate | null): Promise<void> {
  await db.quote.update({ where: { id: quoteId }, data: { followUpSnoozedUntil: until ? new Date(`${until}T00:00:00.000Z`) : null } });
}

/** Settings page convenience. */
export async function getQuoteFollowUpSettings(): Promise<Record<Sector, QuoteFollowUpStep[]> & { from: Date }> {
  const [defaults, org] = await Promise.all([getAllSectorDefaults(), db.organisation.findUniqueOrThrow({ where: { id: ORG_ID }, select: { quoteFollowUpsFrom: true } })]);
  return { DOMESTIC: defaults.DOMESTIC.quoteFollowUpSteps, COMMERCIAL: defaults.COMMERCIAL.quoteFollowUpSteps, from: org.quoteFollowUpsFrom };
}
