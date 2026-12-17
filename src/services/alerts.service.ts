import type { Sector } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { formatGBP } from "@/lib/utils";
import { daysUntil } from "@/services/certification.service";
import { getOverdueChaserSummary } from "@/services/chaser.service";
import { getXeroSyncHealth } from "@/services/xero-sync.service";
import { listOpenTenders } from "@/services/tender.service";

// Reusable server-side aggregation for the dashboard "Alerts & Updates" box.
// A handful of targeted queries (no N+1) -- certifications, overdue
// invoices, and two optional/secondary nudges -- folded into one flat,
// pre-sorted list so the dashboard page only has to render it.

export type AlertSeverity = "red" | "amber";
export type AlertCategory = "certification" | "invoice" | "quote" | "job" | "tender";

export type AlertItem = {
  id: string;
  severity: AlertSeverity;
  category: AlertCategory;
  message: string;
  href: string;
  /** Signed days-from-now used to sort primary alerts most-urgent-first -- more negative (further overdue/expired) sorts earlier. Secondary nudges don't participate in this sort, see getAlerts(). */
  urgencyDays: number;
};

const STALE_QUOTE_DAYS = 7;

async function certificationAlerts(now: Date): Promise<AlertItem[]> {
  // "expiring soon or expired" only -- the 60-day "upcoming" tier is
  // certifications-page-only informational, not alert-worthy yet. 30 days
  // out is the widest net an alert needs to cast, so the query bound
  // matches EXPIRING_SOON_DAYS in certification.service.ts directly.
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() + 30);

  const certs = await db.certification.findMany({
    where: { organisationId: ORG_ID, deletedAt: null, expiryDate: { lte: cutoff } },
    select: { id: true, name: true, expiryDate: true, ownerType: true, user: { select: { name: true } } },
    orderBy: { expiryDate: "asc" },
  });

  return certs.map((c) => {
    const days = daysUntil(c.expiryDate, now);
    const who = c.ownerType === "PERSON" && c.user ? ` (${c.user.name})` : "";
    const message =
      days < 0
        ? `${c.name}${who} expired ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago`
        : days === 0
          ? `${c.name}${who} expires today`
          : `${c.name}${who} expires in ${days} day${days === 1 ? "" : "s"}`;
    return {
      id: `cert-${c.id}`,
      severity: days < 0 ? "red" : "amber",
      category: "certification",
      message,
      href: "/certifications",
      urgencyDays: days,
    };
  });
}

async function overdueInvoiceAlerts(now: Date, sector?: Sector): Promise<AlertItem[]> {
  // Same "overdue" definition as finance.service.ts / invoice.service.ts:
  // explicitly OVERDUE, or unpaid/partially-paid and past its due date.
  const invoices = await db.invoice.findMany({
    where: {
      deletedAt: null,
      customer: { organisationId: ORG_ID, deletedAt: null },
      OR: [{ status: "OVERDUE" }, { status: { in: ["UNPAID", "PARTIALLY_PAID"] }, dueDate: { lt: now } }],
      ...(sector ? { sector } : {}),
    },
    select: { id: true, invoiceNumber: true, amount: true, dueDate: true },
    orderBy: { dueDate: "asc" },
  });

  return invoices.map((inv) => {
    const overdueDays = Math.max(0, daysUntil(inv.dueDate, now) * -1);
    return {
      id: `invoice-${inv.id}`,
      severity: "red",
      category: "invoice",
      message: `Invoice ${inv.invoiceNumber} overdue by ${overdueDays} day${overdueDays === 1 ? "" : "s"} (${formatGBP(Number(inv.amount))})`,
      href: `/invoices/${inv.id}`,
      urgencyDays: -overdueDays,
    };
  });
}

/** Secondary nudge: a sent/viewed quote the customer hasn't responded to in a while. Optional per the brief -- kept clearly lower-priority, appended after the primary alerts rather than interleaved. */
async function staleQuoteAlerts(now: Date, sector?: Sector): Promise<AlertItem[]> {
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - STALE_QUOTE_DAYS);

  const quotes = await db.quote.findMany({
    where: {
      organisationId: ORG_ID,
      deletedAt: null,
      customer: { deletedAt: null },
      status: { in: ["SENT", "VIEWED"] },
      updatedAt: { lte: cutoff },
      ...(sector ? { sector } : {}),
    },
    select: { id: true, quoteNumber: true, updatedAt: true, customer: { select: { name: true } } },
    orderBy: { updatedAt: "asc" },
    take: 5,
  });

  return quotes.map((q) => {
    const days = Math.max(0, daysUntil(q.updatedAt, now) * -1);
    return {
      id: `quote-${q.id}`,
      severity: "amber",
      category: "quote",
      message: `Quote ${q.quoteNumber} (${q.customer.name}) awaiting response for ${days} days`,
      href: `/quotes/${q.id}`,
      urgencyDays: 0,
    };
  });
}

/** Secondary nudge: a job marked complete with no invoice raised yet. */
async function uninvoicedJobAlerts(sector?: Sector): Promise<AlertItem[]> {
  const jobs = await db.job.findMany({
    where: { organisationId: ORG_ID, deletedAt: null, customer: { deletedAt: null }, status: "COMPLETED", invoice: null, ...(sector ? { sector } : {}) },
    select: { id: true, jobNumber: true, customer: { select: { name: true } } },
    orderBy: { actualEnd: "asc" },
    take: 5,
  });

  return jobs.map((j) => ({
    id: `job-${j.id}`,
    severity: "amber",
    category: "job",
    message: `Job ${j.jobNumber} (${j.customer.name}) is complete but not yet invoiced`,
    href: `/jobs/${j.id}`,
    urgencyDays: 0,
  }));
}

/**
 * Everything the dashboard's "Alerts & Updates" box shows, most-urgent-first.
 * The two priority categories (certifications, overdue invoices) are sorted
 * together by urgencyDays ascending, so the most overdue/most expired items
 * lead regardless of category. The two secondary nudges are appended after
 * -- always lower priority, never competing with the primary alerts for the
 * top of the list, per the brief's "keep these optional/secondary".
 */
/** Phase 2A, section 5 -- one summary line, not one per invoice (overdueInvoiceAlerts above already lists each one individually). */
async function overdueChaserSummaryAlert(sector?: Sector): Promise<AlertItem[]> {
  const summary = await getOverdueChaserSummary(sector);
  if (summary.overdueCount === 0) return [];
  return [{
    id: "overdue-chaser-summary",
    severity: "amber",
    category: "invoice",
    message: `Overdue: ${summary.overdueCount} invoice${summary.overdueCount === 1 ? "" : "s"}, ${formatGBP(summary.overdueAmount)} (${summary.chasedThisWeek} chased this week)`,
    href: "/finance/outstanding",
    urgencyDays: 0,
  }];
}

/**
 * Phase 2B, section 5 -- nothing at all unless Xero is connected. A failing
 * sync is red and leads the list (chasers are skipping Xero-linked invoices
 * until it's fixed); invoices whose Xero payments need a look are amber.
 */
async function xeroSyncAlerts(): Promise<AlertItem[]> {
  const health = await getXeroSyncHealth().catch(() => null);
  if (!health?.linked) return [];
  const out: AlertItem[] = [];
  if (health.failing) {
    out.push({
      id: "xero-sync-failing",
      severity: "red",
      category: "invoice",
      message: `Xero sync failing: ${health.lastError ?? "unknown error"} Chasers are skipping Xero-linked invoices until it works again.`,
      href: "/settings/integrations",
      urgencyDays: 0,
    });
  }
  if (health.flaggedCount > 0) {
    out.push({
      id: "xero-payment-flags",
      severity: "amber",
      category: "invoice",
      message: `${health.flaggedCount} invoice${health.flaggedCount === 1 ? "" : "s"} need a check after the Xero payment sync (CIS / short payment or voided in Xero)`,
      href: "/invoices?xero=flagged",
      urgencyDays: 0,
    });
  }
  return out;
}

/**
 * Phase 4B, section 4 -- open tenders from 7 days before the deadline
 * (amber), red from 2 days and when overdue. Computed live, so "Mark
 * submitted" (tenderSubmittedAt) removes them at once; sector-filtered like
 * the rest of the enquiry data.
 */
async function tenderAlerts(sector?: Sector): Promise<AlertItem[]> {
  const tenders = await listOpenTenders(sector);
  return tenders
    .filter((t) => t.alert != null)
    .map((t) => {
      const what = `Tender${t.reference ? ` ${t.reference}` : ""} for ${t.customerName ?? t.company ?? t.name}`;
      return {
        id: `tender-${t.id}`,
        severity: t.alert === "SEVEN_DAY" ? "amber" : "red",
        category: "tender",
        message: t.alert === "OVERDUE" ? `${what} is overdue (was due ${new Date(`${t.dueDate}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}) -- submit or update it` : `${what}: ${t.countdown.toLowerCase()}`,
        href: `/enquiries/${t.id}#tender`,
        urgencyDays: t.daysLeft,
      } satisfies AlertItem;
    });
}

export async function getAlerts(sector?: Sector): Promise<AlertItem[]> {
  const now = new Date();
  // Certifications are staff CSCS/DBS records, not sector work -- never
  // filtered, per the brief's "Certifications... are not filtered".
  const [certs, invoices, quotes, jobs, chaserSummary, xero, tenders] = await Promise.all([
    certificationAlerts(now),
    overdueInvoiceAlerts(now, sector),
    staleQuoteAlerts(now, sector),
    uninvoicedJobAlerts(sector),
    overdueChaserSummaryAlert(sector),
    xeroSyncAlerts(),
    tenderAlerts(sector).catch((err) => { console.error("Tender alerts failed", err); return [] as AlertItem[]; }),
  ]);

  const primary = [...certs, ...invoices, ...tenders].sort((a, b) => a.urgencyDays - b.urgencyDays);
  return [...xero, ...chaserSummary, ...primary, ...quotes, ...jobs];
}
