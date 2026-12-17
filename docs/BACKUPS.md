# Database backups & restore drill

## How it works

A Render Cron Job (`premier-crm-daily-cron` in `render.yaml`) fires once a
day at 08:00 UTC and runs `scripts/run-crons.mjs`, which POSTs to
`/api/cron/backup` (first, before marketing and -- on Mondays -- insights)
with the `x-cron-secret` header. That route
(`src/app/api/cron/backup/route.ts`) calls `runBackup()`
(`src/services/backup.service.ts`), which:

1. Reads every row of every application table via Prisma (a *logical* export,
   not `pg_dump` — the Render web dyno isn't guaranteed to have Postgres
   client tools installed, but Prisma reads work anywhere the app runs).
2. Serialises the snapshot to one JSON document and gzips it.
3. Uploads it to Supabase Storage as `backups/db-backup-<ISO timestamp>.json.gz`.
4. Prunes anything beyond the most recent 30 backups (roughly a month at a
   daily cadence).
5. Writes an `AuditLog` row (`resource: "backup"`, `action: "RUN"`) so the
   go-live readiness page can show the last-backup timestamp.

If Supabase Storage isn't configured (`NEXT_PUBLIC_SUPABASE_URL` /
`SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_STORAGE_BUCKET` missing), the route
no-ops with a warning log and a `{ ok: false }` response — it never crashes
the cron.

## One-time setup

1. Deploy the web service with `NEXT_PUBLIC_SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` set.
2. Deploy `premier-crm-daily-cron` from `render.yaml`.
3. On the cron job, set `APP_URL` to the web service's live URL and
   `CRON_SECRET` to the same value configured on the web service.
4. Trigger a manual run from the Render dashboard (or wait for 08:00 UTC) and
   confirm a `backups/db-backup-*.json.gz` object appears in the Supabase
   Storage bucket. The same run also calls the marketing-reminder endpoint,
   and the insights endpoint on Mondays -- see `scripts/run-crons.mjs`.

## Restore drill

Practice this periodically — a backup nobody has ever restored is not a
backup you can trust.

1. Download the newest backup object from the Supabase Storage bucket
   (Supabase dashboard, or `downloadObject()` in
   `src/lib/storage/supabase.ts` from a one-off script).
2. Decompress it: `gunzip db-backup-<timestamp>.json.gz`.
3. The result is one JSON document with a top-level key per table
   (`customers`, `quotes`, `jobs`, `invoices`, `mediaFiles`, `hotelGroups`,
   `hotelProperties`, `rooms`, `roomVisits`, `roomVisitPhotos`,
   `certifications`, `scalePresets`, `takeoffs`, `takeoffItems`,
   `takeoffMeasurements`, `takeoffFiles` (a drawing's PDFs -- Drawings
   Part 1 Step 4; `takeoffMeasurement.takeoffFileId` references one of
   these), `takeoffNotes` (plan pins -- Drawings Part 2), `takeoffItemPresets` (the rate card -- independent
   of any takeoff; see the schema comment on `TakeoffItemPreset`), `takeoffMaterialDefaults` (one row per
   organisation, the worst-case-materials settings used only for the
   materials list, never the quote -- Drawings Part 2), `sectorDefaults`
   (one row per sector per organisation -- always two rows per org -- the
   per-sector quote terms/deposit/invoice-days/warranty/reminder overrides
   from Sector Phase 1, section 5), `invoicePayments` (every payment ever
   recorded against an invoice, including soft-deleted/undone ones --
   Phase 2A, section 1), `invoiceLineItems` (the lines each invoice is
   made of -- Phase 2A, section 2), `invoiceReminders` (one row per
   chaser step ever attempted against an invoice -- Phase 2A, section 5),
   `xeroConnections` (Phase 2B, section 1 -- the Xero connection history:
   organisation, who connected it and when, last sync, disconnects --
   **with the two token columns deliberately left out**, see below),
   `xeroSettings` (Phase 2B, section 2 -- one row per organisation: the
   Xero account/tax-rate mapping and send options; no secrets),
   `xeroSyncLogs` (Phase 2B, section 5 -- one row per payment-sync run:
   when, cron or Sync now, OK/failed, counts and the error text),
   `staffAbsences` (Phase 3, section 1 -- operatives' holidays, training
   and other days off, including soft-deleted ones),
   `jobBookings` (Phase 3, section 2 -- who is booked on which job on
   which day; the source of truth Job.scheduledStart/End/technicianId are
   derived from),
   `jobLabour` (Phase 3, section 3 -- who actually worked on a job, on
   which day, for how many hours, including soft-deleted rows),
   `followUps` (Phase 4A, section 1 -- the shared follow-up / to-do list,
   open, done and soft-deleted),
   `leadSources` (Phase 4A, section 2 -- the owner's list of where
   enquiries come from, including switched-off ones),
   `referralPartners` (Phase 4A, section 3 -- the trades and agents who
   refer work, including soft-deleted ones),
   `partnerActivities` (Phase 4A, section 3 -- the contact log on each
   partner: calls, visits, thank-yous),
   `quoteFollowUpLogs` (Phase 4A, section 4 -- which quote follow-up
   steps have run for each quote, when, and any error),
   `reviewRequests` (Phase 4A, section 5 -- one Google review request per
   job: channel, when sent, clicked and reminded, and its link token),
   `prospects` (Phase 4B -- commercial outreach prospects, including
   soft-deleted ones), `prospectContacts` (their business contacts,
   including erased ones -- an erased contact's personal fields are
   already overwritten), `prospectActivities` (each prospect's timeline:
   emails, calls, meetings, notes and stage changes),
   ...), each an array of the rows Prisma would
   return from `findMany()` — plus one special key, `customerTags` (see
   below). Restore `takeoffs` before `takeoffFiles` before `takeoffItems`
   before `takeoffMeasurements` (each references one of the earlier ones
   by id), same as `hotelGroups` before `hotelProperties` before `rooms`
   before `roomVisits` before `roomVisitPhotos`. `takeoffNotes` references
   `takeoffs` and optionally `takeoffFiles` -- restore it after both.
   `takeoffItemPresets` (the
   rate card), `takeoffMaterialDefaults`, and `sectorDefaults` have no foreign key to any of
   those -- restore any of the three any time
   after `organisations`. `invoicePayments`, `invoiceLineItems` and
   `invoiceReminders` all reference `invoices` -- restore each after that.
   `xeroConnections`, `xeroSettings` and `xeroSyncLogs` reference only
   `organisations` -- restore any of them any time after that.
   `staffAbsences` references `organisations` and `users` -- restore it
   after both. `jobBookings` references `organisations`, `jobs` and
   (optionally) `users` -- restore it after all three. `jobLabour`
   references `organisations`, `jobs` and `users` -- same.
   `leadSources` references only `organisations` -- restore it straight
   after that. `referralPartners` references `organisations` and,
   optionally, `customers` (a partner who is also a customer) -- restore it
   after both. Because `enquiries` and `customers` now carry an optional
   `leadSourceId`, and `enquiries` an optional `referralPartnerId`, restore
   `leadSources` before `customers`, then `customers`, then
   `referralPartners`, then `enquiries` (or restore those columns as null
   and update them afterwards). `partnerActivities` references
   `referralPartners` and `users` -- restore it after both.
   `quoteFollowUpLogs` references `quotes` -- restore it after that.
   `reviewRequests` references `organisations`, `jobs` and `customers` --
   restore it after all three.
   `followUps` references `organisations` and, optionally, `customers`,
   `enquiries`, `quotes`, `jobs`, `referralPartners` and `users`
   (assignee) -- restore it after all of those, and after `prospects`
   (Phase 4B: an optional `prospectId`).
   `prospects` references `organisations` and, optionally, `hotelProperties`,
   `hotelGroups`, `customers`, `referralPartners` and `users` (owner) --
   restore it after all of those, and before `enquiries` (which now carry an
   optional `prospectId`; or restore that column as null and update it
   afterwards). `prospectContacts` references `prospects`;
   `prospectActivities` references `prospects` and, optionally,
   `prospectContacts` -- restore contacts, then activities.
4. To actually restore into a scratch database: spin up a throwaway Postgres
   (e.g. a local Docker container or a new free Render Postgres) — confirm
   its URL points to localhost/a disposable instance, never a real
   database — run `npx prisma db push` against it to create the schema
   (fine here: this is a throwaway target, not the real database that
   `docs/DATABASE_CHANGES.md` bans `db push` against), then write a small
   script that reads the JSON and calls `db.<model>.createMany({ data: ... })`
   per table, in an order that respects foreign keys (organisations and
   users first, then customers, then everything that references them).
5. Restore customer tags last, once both customers and tags exist.
   `customerTags` isn't a table — it's the implicit Customer<->Tag join
   (`@relation("CustomerTags")` in `schema.prisma`), captured in the backup
   as `{ customerId, tagIds }` pairs since Prisma has no `findMany()` for an
   implicit join table directly. Restore it by looping the array and calling
   `db.customer.update({ where: { id: customerId }, data: { tags: { connect: tagIds.map((id) => ({ id })) } } })`
   for each entry.
6. **Xero tokens are never in a backup.** `XeroConnection.accessTokenEnc`
   and `refreshTokenEnc` are excluded by an explicit `select` in
   `snapshotAllTables()` (even though they're encrypted at rest), so a
   backup file can never be used to act on the company's Xero account.
   Restored `xeroConnections` rows therefore have no tokens: after a
   restore, open Settings -> Integrations and press **Reconnect Xero**.
   Every invoice's `xeroInvoiceId` and payment's `xeroPaymentId` link is
   restored as normal, so nothing is pushed twice after reconnecting.
7. `WeatherCache` and `BankHolidayCache` are deliberately not in the
   backup (see the comments in `snapshotAllTables()`) — one is a
   geocoded-forecast cache, the other a copy of GOV.UK's bank holiday list
   (Phase 3); neither is business data and both refill themselves.
8. Confirm row counts match the original and spot-check a customer record
   end to end (profile, properties, a quote, a job, its tags).

## What this doesn't cover

This is tooling, not a compliance guarantee. The operator is responsible for
deciding an actual retention policy, testing restores on a real schedule, and
upgrading off Render's **free** Postgres plan before storing real customer
data — free databases are deleted automatically roughly 30 days after
creation, backups or not. See the go-live readiness page
(`/settings/security`) for a live checklist.
