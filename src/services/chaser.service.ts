import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { ORG_ID, getOrgSettings } from "@/lib/settings";
import { appUrl } from "@/lib/url";
import { formatGBP } from "@/lib/utils";
import { isEmailConfigured, sendMarketingEmail } from "@/lib/messaging/email";
import { nextChaserStepToSend, renderChaserMergeFields, type ChaserStep } from "@/lib/chaser-math";
import { getSectorDefault } from "@/services/sector-defaults.service";
import { getXeroSyncHealth } from "@/services/xero-sync.service";

// Phase 2A, section 5 -- the cron-triggered run (and "Chase now") both go
// through runDueChasers/sendChaserStep below. Off by default: a sector's
// chasersEnabled must be explicitly switched on in Settings before any of
// this ever sends anything.

function bankDetailsText(org: { bankAccountName: string | null; bankSortCode: string | null; bankAccountNumber: string | null; paymentInstructions: string | null }): string {
  const lines: string[] = [];
  if (org.bankAccountName) lines.push(`Account name: ${org.bankAccountName}`);
  if (org.bankSortCode) lines.push(`Sort code: ${org.bankSortCode}`);
  if (org.bankAccountNumber) lines.push(`Account number: ${org.bankAccountNumber}`);
  if (org.paymentInstructions) lines.push(org.paymentInstructions);
  return lines.join("\n");
}

async function viewUrlFor(invoiceId: string, existingToken: string | null): Promise<string> {
  const token = existingToken ?? randomBytes(24).toString("hex");
  if (!existingToken) await db.invoice.update({ where: { id: invoiceId }, data: { viewToken: token } });
  return `${appUrl()}/invoice/${token}`;
}

type EligibleInvoice = {
  id: string;
  invoiceNumber: string;
  amount: unknown;
  dueDate: Date;
  sector: "DOMESTIC" | "COMMERCIAL";
  poNumber: string | null;
  viewToken: string | null;
  customerId: string;
  xeroInvoiceId: string | null;
  customer: { name: string; email: string | null; doNotChase: boolean };
  reminders: Array<{ step: number; sentAt: Date | null }>;
};

/** Every invoice that COULD be chased, before per-step/per-day checks -- the brief's own send-rule list minus "that step hasn't been sent before" and "max one per day", which need the sector's steps to evaluate. */
async function loadEligibleInvoices(): Promise<EligibleInvoice[]> {
  const rows = await db.invoice.findMany({
    where: {
      deletedAt: null,
      sentAt: { not: null },
      status: { in: ["UNPAID", "PARTIALLY_PAID"] },
      chasersPausedAt: null,
      customer: { organisationId: ORG_ID, deletedAt: null, doNotChase: false, email: { not: null } },
    },
    select: {
      id: true, invoiceNumber: true, amount: true, dueDate: true, sector: true, poNumber: true, viewToken: true, customerId: true,
      xeroInvoiceId: true,
      customer: { select: { name: true, email: true, doNotChase: true } },
      reminders: { select: { step: true, sentAt: true } },
    },
  });
  return rows as EligibleInvoice[];
}

export type ChaserRunResult = { sent: number; skipped: number; errors: number };

export async function runDueChasers(): Promise<ChaserRunResult> {
  const today = new Date();
  // Phase 2B, section 5 -- a Xero-linked invoice's payments come from Xero.
  // If the last sync failed (or Xero needs reconnecting), its CRM status may
  // be stale, so it is never chased until a sync succeeds.
  const xeroHealth = await getXeroSyncHealth().catch(() => null);
  const skipXeroLinked = xeroHealth ? xeroHealth.linked && xeroHealth.failing : false;
  const invoices = (await loadEligibleInvoices()).filter((inv) => !(skipXeroLinked && inv.xeroInvoiceId));
  const sectorStepsCache = new Map<string, ChaserStep[] | null>();

  let sent = 0;
  let skipped = 0;
  let errors = 0;

  for (const invoice of invoices) {
    if (!sectorStepsCache.has(invoice.sector)) {
      const sectorDefault = await getSectorDefault(invoice.sector);
      sectorStepsCache.set(invoice.sector, sectorDefault.chasersEnabled ? sectorDefault.chaserSteps : null);
    }
    const steps = sectorStepsCache.get(invoice.sector);
    if (!steps || steps.length === 0) {
      skipped++;
      continue;
    }

    // Max one email per invoice per day, regardless of step.
    const sentToday = invoice.reminders.some((r) => r.sentAt && isSameDay(r.sentAt, today));
    if (sentToday) {
      skipped++;
      continue;
    }

    const alreadySentOffsets = invoice.reminders.filter((r) => r.sentAt).map((r) => r.step);
    const step = nextChaserStepToSend(invoice.dueDate, today, steps, alreadySentOffsets);
    if (!step) {
      skipped++;
      continue;
    }

    try {
      await sendChaserStep(invoice, step);
      sent++;
    } catch (err) {
      errors++;
      await db.invoiceReminder.upsert({
        where: { invoiceId_step: { invoiceId: invoice.id, step: step.offsetDays } },
        update: { error: String(err instanceof Error ? err.message : err) },
        create: { invoiceId: invoice.id, step: step.offsetDays, error: String(err instanceof Error ? err.message : err) },
      });
    }
  }

  return { sent, skipped, errors };
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Shared by the cron run above and "Chase now" on the detail page -- actually sends one step's email and records it. Throws on failure (callers decide how to record that). */
export async function sendChaserStep(invoice: EligibleInvoice, step: ChaserStep): Promise<void> {
  if (!invoice.customer.email) throw new Error("No email on file.");
  if (!isEmailConfigured()) throw new Error("RESEND_API_KEY is not set.");

  const org = await getOrgSettings();
  const viewUrl = await viewUrlFor(invoice.id, invoice.viewToken);
  const daysOverdue = Math.max(0, Math.round((Date.now() - invoice.dueDate.getTime()) / (1000 * 60 * 60 * 24)));
  const merge: Record<string, string> = {
    name: invoice.customer.name,
    invoiceNumber: invoice.invoiceNumber,
    amount: formatGBP(Number(invoice.amount)),
    dueDate: invoice.dueDate.toLocaleDateString("en-GB"),
    daysOverdue: String(daysOverdue),
    po: invoice.poNumber ?? "",
    bankDetails: bankDetailsText(org),
    portalLink: viewUrl,
  };

  const subject = renderChaserMergeFields(step.subject, merge);
  const bodyText = renderChaserMergeFields(step.body, merge);
  const html = bodyText
    .split("\n\n")
    .map((p) => `<p style="margin:0 0 14px;">${p.replace(/\n/g, "<br/>")}</p>`)
    .join("");

  await sendMarketingEmail({ to: invoice.customer.email, subject, html });

  await db.invoiceReminder.upsert({
    where: { invoiceId_step: { invoiceId: invoice.id, step: step.offsetDays } },
    update: { sentAt: new Date(), error: null },
    create: { invoiceId: invoice.id, step: step.offsetDays, sentAt: new Date() },
  });
  await db.communicationLog.create({
    data: { customerId: invoice.customerId, direction: "OUTBOUND", channel: "EMAIL", subject, body: bodyText },
  });
  await db.timelineEvent.create({
    data: {
      customerId: invoice.customerId,
      invoiceId: invoice.id,
      type: "INVOICE_CHASED",
      title: `Chaser sent for invoice ${invoice.invoiceNumber} (step ${step.offsetDays >= 0 ? "+" : ""}${step.offsetDays}d)`,
    },
  });
}

/** For "Chase now" (preview first) on the detail page -- the step that WOULD send right now, without sending it. */
export async function previewNextChaserStep(invoiceId: string): Promise<{ step: ChaserStep; rendered: { subject: string; body: string } } | null> {
  const invoice = (await db.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true, invoiceNumber: true, amount: true, dueDate: true, sector: true, poNumber: true, viewToken: true, customerId: true,
      xeroInvoiceId: true,
      customer: { select: { name: true, email: true, doNotChase: true } },
      reminders: { select: { step: true, sentAt: true } },
    },
  })) as EligibleInvoice | null;
  if (!invoice) return null;

  const sectorDefault = await getSectorDefault(invoice.sector);
  const steps = sectorDefault.chasersEnabled ? sectorDefault.chaserSteps : null;
  if (!steps || steps.length === 0) return null;

  const alreadySentOffsets = invoice.reminders.filter((r) => r.sentAt).map((r) => r.step);
  // "Chase now" always offers the NEXT unsent step, even if none is
  // technically due by date yet -- it's an explicit manual action, not
  // the automatic run, so the date gate doesn't apply.
  const unsent = steps.filter((s) => !alreadySentOffsets.includes(s.offsetDays)).sort((a, b) => a.offsetDays - b.offsetDays);
  const step = unsent[0];
  if (!step) return null;

  const org = await getOrgSettings();
  const daysOverdue = Math.max(0, Math.round((Date.now() - invoice.dueDate.getTime()) / (1000 * 60 * 60 * 24)));
  const merge: Record<string, string> = {
    name: invoice.customer.name,
    invoiceNumber: invoice.invoiceNumber,
    amount: formatGBP(Number(invoice.amount)),
    dueDate: invoice.dueDate.toLocaleDateString("en-GB"),
    daysOverdue: String(daysOverdue),
    po: invoice.poNumber ?? "",
    bankDetails: bankDetailsText(org),
    portalLink: invoice.viewToken ? `${appUrl()}/invoice/${invoice.viewToken}` : "(a link will be generated when this is sent)",
  };
  return { step, rendered: { subject: renderChaserMergeFields(step.subject, merge), body: renderChaserMergeFields(step.body, merge) } };
}

export async function chaseNow(invoiceId: string): Promise<{ ok: boolean; message: string }> {
  const invoice = (await db.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true, invoiceNumber: true, amount: true, dueDate: true, sector: true, poNumber: true, viewToken: true, customerId: true,
      xeroInvoiceId: true,
      customer: { select: { name: true, email: true, doNotChase: true } },
      reminders: { select: { step: true, sentAt: true } },
    },
  })) as EligibleInvoice | null;
  if (!invoice) return { ok: false, message: "Invoice not found." };
  if (!invoice.customer.email) return { ok: false, message: "This customer has no email on file." };

  const preview = await previewNextChaserStep(invoiceId);
  if (!preview) return { ok: false, message: "No chaser step available -- check that chasers are enabled for this sector, and every step hasn't already been sent." };

  try {
    await sendChaserStep(invoice, preview.step);
    return { ok: true, message: `Sent to ${invoice.customer.email}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Send failed." };
  }
}

export async function pauseChasing(invoiceId: string, paused: boolean): Promise<void> {
  await db.invoice.update({ where: { id: invoiceId }, data: { chasersPausedAt: paused ? new Date() : null } });
}

/** Dashboard/alerts line: "Overdue: N invoices, £X (M chased this week)". */
export async function getOverdueChaserSummary(sector?: "DOMESTIC" | "COMMERCIAL"): Promise<{ overdueCount: number; overdueAmount: number; chasedThisWeek: number }> {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const [overdueInvoices, chasedThisWeek] = await Promise.all([
    db.invoice.findMany({
      where: {
        deletedAt: null,
        status: { in: ["UNPAID", "PARTIALLY_PAID"] },
        dueDate: { lt: now },
        customer: { organisationId: ORG_ID, deletedAt: null },
        ...(sector ? { sector } : {}),
      },
      select: { amount: true },
    }),
    db.invoiceReminder.count({ where: { sentAt: { gte: weekAgo }, invoice: sector ? { sector } : undefined } }),
  ]);
  return {
    overdueCount: overdueInvoices.length,
    overdueAmount: +overdueInvoices.reduce((sum, i) => sum + Number(i.amount), 0).toFixed(2),
    chasedThisWeek,
  };
}
