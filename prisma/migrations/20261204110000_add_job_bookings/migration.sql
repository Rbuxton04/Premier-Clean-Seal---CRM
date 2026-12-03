-- Phase 3, section 2: several operatives per job, across several days.
-- Additive only: the new JobBooking table, plus a backfill from the
-- existing single-technician schedule so every scheduled job keeps showing
-- where it did before. Job.scheduledStart/scheduledEnd/technicianId are not
-- changed here; from now on the app keeps them in step from JobBooking.

-- CreateTable
CREATE TABLE "JobBooking" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "userId" TEXT,
    "startTime" TEXT,
    "endTime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobBooking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobBooking_organisationId_date_idx" ON "JobBooking"("organisationId", "date");

-- CreateIndex
CREATE INDEX "JobBooking_jobId_idx" ON "JobBooking"("jobId");

-- CreateIndex
CREATE INDEX "JobBooking_userId_date_idx" ON "JobBooking"("userId", "date");

-- AddForeignKey
ALTER TABLE "JobBooking" ADD CONSTRAINT "JobBooking_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobBooking" ADD CONSTRAINT "JobBooking_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobBooking" ADD CONSTRAINT "JobBooking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill: for each non-deleted job with a scheduledStart, one booking per
-- working weekday from its start date to its end date (most jobs are one
-- day), for its technician (or a "to be confirmed" slot when it has none).
-- Dates and HH:MM times are UK local (Europe/London); stored timestamps are
-- UTC. The start date is always kept even if it isn't a working weekday, so
-- no scheduled job disappears from the calendar. Runs are capped at 60 days
-- as a guard against a bad end date. Ids are deterministic ("bkf" + md5)
-- so the statement needs no extension. Bank holidays aren't known to SQL;
-- that only matters for a multi-day job spanning one, which the crew panel
-- will flag.
INSERT INTO "JobBooking" ("id", "organisationId", "jobId", "date", "userId", "startTime", "endTime", "createdAt")
SELECT
  'bkf' || md5(j."id" || ':' || d.day::date::text),
  j."organisationId",
  j."id",
  d.day::date,
  j."technicianId",
  to_char(j.start_local, 'HH24:MI'),
  CASE WHEN j.end_local IS NOT NULL THEN to_char(j.end_local, 'HH24:MI') END,
  CURRENT_TIMESTAMP
FROM (
  SELECT
    job."id", job."organisationId", job."technicianId",
    (job."scheduledStart" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/London' AS start_local,
    (job."scheduledEnd" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/London' AS end_local
  FROM "Job" job
  WHERE job."deletedAt" IS NULL AND job."scheduledStart" IS NOT NULL
) j
JOIN "Organisation" o ON o."id" = j."organisationId"
CROSS JOIN LATERAL generate_series(
  j.start_local::date,
  GREATEST(j.start_local::date, LEAST(COALESCE(j.end_local::date, j.start_local::date), j.start_local::date + 60)),
  interval '1 day'
) AS d(day)
WHERE d.day::date = j.start_local::date
   OR EXTRACT(ISODOW FROM d.day)::int = ANY(COALESCE(o."workingWeekdays", ARRAY[1, 2, 3, 4, 5]));
