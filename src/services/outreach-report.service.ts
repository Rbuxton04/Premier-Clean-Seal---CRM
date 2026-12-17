import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { dateToUkWallTime } from "@/lib/crew-booking";
import { addDaysYmd, targetProgress, weekRange, weeklyOutreachStats, type OutreachActivityLite, type TargetProgress, type WeeklyOutreachStats } from "@/lib/outreach-math";
import { normaliseWeeklyTargets } from "@/lib/outreach-templates";
import { ukToday } from "@/services/follow-up.service";

// Phase 4B -- outreach figures (dashboard card, Monday report; section 5 adds
// the Insights funnel). Counting rules live in src/lib/outreach-math.ts.
// Deliberately not sector-filtered: every prospect is commercial work.

export type WeeklyOutreach = { range: { start: string; end: string }; stats: WeeklyOutreachStats; progress: TargetProgress[]; hasTargets: boolean; anyProspects: boolean };

/** UTC instants that safely cover a UK date range (filtered to exact UK dates afterwards). */
function coverRange(range: { start: string; end: string }) {
  return { gte: new Date(`${addDaysYmd(range.start, -1)}T00:00:00Z`), lt: new Date(`${addDaysYmd(range.end, 2)}T00:00:00Z`) };
}

export async function loadOutreachActivities(range: { start: string; end: string }): Promise<OutreachActivityLite[]> {
  const rows = await db.prospectActivity.findMany({
    where: { occurredAt: coverRange(range), prospect: { organisationId: ORG_ID, deletedAt: null } },
    select: { prospectId: true, kind: true, outcome: true, toStage: true, occurredAt: true },
    orderBy: { occurredAt: "asc" },
  });
  return rows.map((r) => ({ prospectId: r.prospectId, kind: r.kind, outcome: r.outcome, toStage: r.toStage, date: dateToUkWallTime(r.occurredAt).date }));
}

export async function loadProspectEnquiries(range: { start: string; end: string }): Promise<Array<{ prospectId: string; date: string }>> {
  const rows = await db.enquiry.findMany({
    where: { organisationId: ORG_ID, prospectId: { not: null }, createdAt: coverRange(range) },
    select: { prospectId: true, createdAt: true },
  });
  return rows.map((r) => ({ prospectId: r.prospectId as string, date: dateToUkWallTime(r.createdAt).date }));
}

/** "Outreach this week" (offset 0) or last week (offset -1). Overdue follow-ups are as of today either way. */
export async function getWeeklyOutreach(offset = 0): Promise<WeeklyOutreach> {
  const today = ukToday();
  const range = weekRange(today, offset);
  const [activities, enquiries, overdue, org, anyProspects] = await Promise.all([
    loadOutreachActivities(range),
    loadProspectEnquiries(range),
    db.followUp.count({ where: { organisationId: ORG_ID, prospectId: { not: null }, completedAt: null, deletedAt: null, dueDate: { lt: new Date(`${today}T00:00:00Z`) }, prospect: { deletedAt: null } } }),
    db.organisation.findUniqueOrThrow({ where: { id: ORG_ID }, select: { outreachWeeklyTargets: true } }),
    db.prospect.count({ where: { organisationId: ORG_ID, deletedAt: null } }).then((n) => n > 0),
  ]);
  const stats = weeklyOutreachStats(activities, enquiries, range, overdue);
  const targets = normaliseWeeklyTargets(org.outreachWeeklyTargets);
  return { range, stats, progress: targetProgress(stats, targets), hasTargets: Object.values(targets).some((v) => v != null), anyProspects };
}
