import { gzipSync } from "zlib";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { writeAudit } from "@/lib/audit";
import { isSupabaseStorageConfigured, uploadFile, listObjectKeys, deleteObject } from "@/lib/storage/supabase";

const BACKUP_PREFIX = "backups/";
const RETENTION = 30; // keep the last 30 daily backups

/**
 * Logical (not pg_dump) backup: every row in every application table,
 * serialised to one gzipped JSON file. Chosen over shelling out to pg_dump
 * because the Render web dyno isn't guaranteed to have the Postgres client
 * tools installed — Prisma reads work anywhere the app itself already runs.
 */
async function snapshotAllTables() {
  const [
    organisations, users, permissions, customers, tags, properties, workLogs,
    enquiries, aiAnalyses, quotes, quoteLineItems, jobs, materialUsages, products,
    mediaFiles, warranties, invoices, reminders, campaigns, timelineEvents,
    communications, healthScores, insightReports, auditLogs, portalTokens, pendingAiTasks,
    hotelGroups, hotelProperties, rooms, roomVisits, roomVisitPhotos, certifications,
    scalePresets, takeoffs, takeoffItems, takeoffMeasurements, takeoffItemPresets, takeoffFiles,
    takeoffNotes, takeoffMaterialDefaults, sectorDefaults, invoicePayments, invoiceLineItems, invoiceReminders,
    xeroConnections, xeroSettings, xeroSyncLogs,
    staffAbsences, jobBookings, jobLabour,
    followUps, leadSources, referralPartners, partnerActivities, quoteFollowUpLogs, reviewRequests,
    prospects, prospectContacts, prospectActivities,
    customerTagRows,
    // BankHolidayCache (Phase 3) is left out for the same reason as
    // WeatherCache below -- a re-fetchable copy of GOV.UK's list.
    // WeatherCache is deliberately left out -- it's only a geocoded-forecast
    // cache (keyed by lat/lng/date, not org-scoped), not business data, and
    // is cheap to re-fetch if ever needed, so it isn't worth including here.
  ] = await db.$transaction([
    db.organisation.findMany(),
    db.user.findMany(),
    db.permission.findMany(),
    db.customer.findMany(),
    db.tag.findMany(),
    db.property.findMany(),
    db.propertyWorkLog.findMany(),
    db.enquiry.findMany(),
    db.aIAnalysis.findMany(),
    db.quote.findMany(),
    db.quoteLineItem.findMany(),
    db.job.findMany(),
    db.materialUsage.findMany(),
    db.product.findMany(),
    db.mediaFile.findMany(),
    db.warranty.findMany(),
    db.invoice.findMany(),
    db.marketingReminder.findMany(),
    db.campaign.findMany(),
    db.timelineEvent.findMany(),
    db.communicationLog.findMany(),
    db.jobHealthScore.findMany(),
    db.insightReport.findMany(),
    db.auditLog.findMany(),
    db.portalToken.findMany(),
    db.pendingAITask.findMany(),
    db.hotelGroup.findMany(),
    db.hotelProperty.findMany(),
    db.room.findMany(),
    db.roomVisit.findMany(),
    db.roomVisitPhoto.findMany(),
    db.certification.findMany(),
    db.scalePreset.findMany(),
    db.takeoff.findMany(),
    db.takeoffItem.findMany(),
    db.takeoffMeasurement.findMany(),
    db.takeoffItemPreset.findMany(),
    db.takeoffFile.findMany(),
    db.takeoffNote.findMany(),
    db.takeoffMaterialDefaults.findMany(),
    db.sectorDefaults.findMany(),
    db.invoicePayment.findMany(),
    db.invoiceLineItem.findMany(),
    db.invoiceReminder.findMany(),
    // Phase 2B -- the connection's history (which organisation, who
    // connected it, when, last sync), but NEVER its accessTokenEnc /
    // refreshTokenEnc: tokens must not be written to a backup file, even
    // encrypted. An explicit select (not omit) so a future token-like
    // column is excluded by default rather than leaked by default. After a
    // restore, the owner just presses Reconnect Xero.
    db.xeroConnection.findMany({
      select: {
        id: true, organisationId: true, xeroConnectionId: true, tenantId: true, tenantName: true, pendingTenants: true,
        expiresAt: true, scopes: true, connectedById: true, connectedAt: true, lastSyncAt: true, lastError: true,
        needsReconnect: true, disconnectedAt: true, disconnectedById: true, createdAt: true, updatedAt: true,
      },
    }),
    db.xeroSettings.findMany(),
    db.xeroSyncLog.findMany(),
    db.staffAbsence.findMany(),
    db.jobBooking.findMany(),
    db.jobLabour.findMany(),
    db.followUp.findMany(),
    db.leadSource.findMany(),
    db.referralPartner.findMany(),
    db.partnerActivity.findMany(),
    db.quoteFollowUpLog.findMany(),
    db.reviewRequest.findMany(),
    // Phase 4B -- commercial outreach.
    db.prospect.findMany(),
    db.prospectContact.findMany(),
    db.prospectActivity.findMany(),
    // The Customer<->Tag link is an implicit many-to-many join table (see
    // the @relation("CustomerTags") on Customer.tags / Tag.customers in
    // schema.prisma) -- Prisma has no findMany() for it directly, so it's
    // captured here as each customer's id plus its tag ids instead.
    db.customer.findMany({ select: { id: true, tags: { select: { id: true } } } }),
  ]);

  const customerTags = customerTagRows.map((c) => ({ customerId: c.id, tagIds: c.tags.map((t) => t.id) }));

  return {
    takenAt: new Date().toISOString(),
    organisations, users, permissions, customers, tags, properties, workLogs,
    enquiries, aiAnalyses, quotes, quoteLineItems, jobs, materialUsages, products,
    mediaFiles, warranties, invoices, reminders, campaigns, timelineEvents,
    communications, healthScores, insightReports, auditLogs, portalTokens, pendingAiTasks,
    hotelGroups, hotelProperties, rooms, roomVisits, roomVisitPhotos, certifications,
    scalePresets, takeoffs, takeoffItems, takeoffMeasurements, takeoffItemPresets, takeoffFiles,
    takeoffNotes, takeoffMaterialDefaults, sectorDefaults, invoicePayments, invoiceLineItems, invoiceReminders,
    xeroConnections, xeroSettings, xeroSyncLogs,
    staffAbsences, jobBookings, jobLabour,
    followUps, leadSources, referralPartners, partnerActivities, quoteFollowUpLogs, reviewRequests,
    prospects, prospectContacts, prospectActivities,
    customerTags,
  };
}

export type BackupResult =
  | { ok: true; key: string; sizeBytes: number; pruned: number }
  | { ok: false; message: string };

export async function runBackup(): Promise<BackupResult> {
  if (!isSupabaseStorageConfigured()) {
    console.warn("[backup] Supabase Storage is not configured (NEXT_PUBLIC_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY/SUPABASE_STORAGE_BUCKET) — skipping backup. Set these before storing real customer data.");
    return { ok: false, message: "Storage is not configured — no backup was taken." };
  }

  const snapshot = await snapshotAllTables();
  const json = JSON.stringify(snapshot, (_key, value) => (typeof value === "bigint" ? value.toString() : value));
  const gzipped = gzipSync(Buffer.from(json, "utf8"));

  const key = `${BACKUP_PREFIX}db-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json.gz`;
  await uploadFile(key, gzipped, "application/gzip");

  let pruned = 0;
  try {
    const keys = (await listObjectKeys(BACKUP_PREFIX)).sort(); // ISO timestamps in the key sort chronologically
    const stale = keys.slice(0, Math.max(0, keys.length - RETENTION));
    for (const staleKey of stale) {
      await deleteObject(staleKey);
      pruned += 1;
    }
  } catch (err) {
    console.error("[backup] retention sweep failed (backup itself still succeeded)", err);
  }

  await writeAudit({ action: "RUN", resource: "backup", after: { key, sizeBytes: gzipped.byteLength, pruned } });

  return { ok: true, key, sizeBytes: gzipped.byteLength, pruned };
}

/** Timestamp of the most recent successful backup, for the go-live readiness page. */
export async function getLastBackupAt(): Promise<Date | null> {
  const last = await db.auditLog.findFirst({
    where: { organisationId: ORG_ID, resource: "backup", action: "RUN" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return last?.createdAt ?? null;
}
