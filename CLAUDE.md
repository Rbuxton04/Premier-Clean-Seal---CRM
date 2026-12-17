# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Premier Clean & Seal CRM — a full customer-lifecycle platform (enquiry → AI
analysis → quote → job → completion → warranty → marketing follow-up →
repeat customer) plus a Drawings/takeoff measuring tool, hotel/room
tracking, and commercial invoicing (CIS, payment terms, automated
chasers). Single-tenant: every query is scoped to one hardcoded
`ORG_ID` (`src/lib/settings.ts`), not a real multi-tenant org model.

Stack: Next.js 14.2.25 (App Router) + TypeScript, Tailwind, Prisma 5 +
PostgreSQL (Supabase-hosted), Clerk v6 for staff auth, deployed on
Render. No test framework and no ESLint config exist in this repo —
correctness is verified via `tsc`, `next build`, and a suite of
hand-written, dependency-free Node scripts (see Commands).

## Commands

```bash
npm run dev                 # http://localhost:3000
npm run build                # prisma generate && next build
npm run db:seed              # seed org + sample data (prisma/seed.ts)
npm run db:studio            # Prisma Studio
```

**Typecheck** (no `npm run typecheck` script exists):
```bash
node "node_modules/typescript/bin/tsc" --noEmit
```

**Full build check** (the other half of "did this compile" — `next build`
catches Client/Server Component boundary violations that `tsc` alone
does not, e.g. a file importing `next/headers` reachable from a Client
Component):
```bash
node "node_modules/next/dist/bin/next" build
```
A `next/font` webpack error ("Cannot read properties of null (reading
'1')") on an otherwise-unrelated change is a known transient network
blip fetching Google Fonts — retry the build before investigating further.

**Run a single verification script** — every `scripts/check-*.mjs` is a
standalone, dependency-free proof of one pure module in `src/lib/`
(no DB, no Next, no live Postgres needed), imported directly from its
`.ts` source:
```bash
node --experimental-strip-types scripts/check-invoice-payments.mjs
```
There is no single "run all tests" command; run the specific
`check-*.mjs` for whatever you changed. These scripts are the project's
actual test suite — when you add a new pure business-logic module,
add a matching `check-*.mjs` alongside it rather than reaching for a
test framework that isn't set up here.

**Windows/PowerShell note:** the project path contains `&`
(`PC&S CRM APP`), which breaks `npx`/plain `npm run` invocation via
`cmd.exe`-based resolution. Invoke binaries directly as shown above
(`node "node_modules/<pkg>/..."`) rather than via `npx`.

## Database & migrations

**Never run `prisma migrate dev`, `prisma db push`, or `prisma migrate
reset` against a real database.** Full rules are in
`docs/DATABASE_CHANGES.md` — read it before touching `prisma/schema.prisma`.
Summary: migrations are written by hand (`prisma/migrations/<timestamp>_<name>/migration.sql`),
additive-only by default (new nullable/defaulted columns, new tables —
never a required column with no default on a non-empty table without
an explicit backfill: add nullable, `UPDATE` to backfill, then `SET
NOT NULL`, all in the same migration), and the only command ever
allowed to touch the real database is `prisma migrate deploy`, run
automatically by the Render build.

**Verifying a migration without a live database:** compare the
hand-written SQL against an offline schema-to-schema diff —
```bash
node "node_modules/prisma/build/index.js" migrate diff --from-schema-datamodel <schema-before.prisma> --to-schema-datamodel prisma/schema.prisma --script
```
— and confirm the output matches the migration file. Get
`<schema-before.prisma>` via `git show <prior-commit>:prisma/schema.prisma`.
This is the standing substitute for the live-DB verification
`docs/DATABASE_CHANGES.md` describes, used throughout this project's
history because the usual dev sandbox has no live Postgres.

**New table checklist:** add it to `snapshotAllTables()` in
`src/services/backup.service.ts` (both the destructure and the
`db.$transaction` array) and document its restore-ordering dependency
in `docs/BACKUPS.md`. New *columns* on an existing table need no
changes there — a plain `findMany()` already picks them up.

`scripts/baseline-migrations.mjs` runs before every `migrate deploy`
in the Render build; it exists for one specific historical gap
(a table created by `db push` before migrations existed) and should
never be extended for a new migration.

## Architecture

### Service / validator / action layering

Each domain has a `src/services/<domain>.service.ts` with **hand-written
return types** (`CustomerWithDetail`, `InvoiceDetail`, etc.) rather than
relying on Prisma's inferred types — this keeps the shape stable across
the function-call boundary regardless of how the `include`/`select`
is structured internally. A `src/validators/<domain>.ts` holds the Zod
schemas. Mutations go through a Server Action in
`src/app/(crm)/<route>/actions.ts`, which: parses `FormData` with the
Zod schema, calls the service function, writes an audit entry, and
calls `revalidatePath`. Pages read directly via the service functions
(Server Components), never via the actions.

### Permissions and audit

`src/lib/permissions.ts` defines `Role` (`ADMIN`, `OFFICE`, `ESTIMATOR`,
`TECHNICIAN`, `SALES`, `READONLY`, `ACCOUNTANT`) and a `Resource` union
checked against `DEFAULT_PERMISSIONS`, with an org-level `Permission`
table override. `ADMIN` always passes. Use `requirePermission(resource,
action)` or `requireAdmin()` inside Server Actions — never trust a
client-side role check as the real boundary. `src/lib/audit.ts`'s
`writeAudit()` is called from the **action layer**, after the mutation
succeeds, not from inside the service function.

### Soft delete

Financial and customer-facing records (`Customer`, `Job`, `Quote`,
`Invoice`, `Property`) use `deletedAt`/`deletedById` rather than a hard
delete — invoices and jobs especially must survive for UK retention
periods. Restore actions exist at `/settings/deleted`.

### The "seam" pattern for optional integrations

Every third-party integration — Clerk, Supabase Storage, Resend email,
Twilio SMS, Mapbox, the AI provider — has an `isXConfigured()` check
(reading one or more env vars) and **no-ops gracefully** rather than
throwing when unset: uploads skip client-side, emails fall back to an
in-app link for staff to share manually, the map shows a plain list,
AI panels show a "not configured" state. When adding a new integration,
follow this pattern rather than making the feature hard-require the key.
See `.env.example` for the full list and what each one gates.

### Sector filtering (Domestic vs Commercial)

`src/lib/sector.ts` is a **pure** module (types, labels, colours,
`mapPropertyTypeToSector`) safe to import from Client Components.
`src/lib/sector-filter.ts` is **server-only** (`cookies()`-based) and
must never be imported by anything reachable from a Client Component —
this split exists because `next build` (not `tsc`) fails the whole
build if a `next/headers` import is transitively reachable from client
code. The top-bar All/Domestic/Commercial switch is a plain cookie
(`pcs_sector`) set via a `"use server"` action and read server-side in
layouts/pages; almost every list/dashboard/export respects it except
Properties, Drawings, Gallery, Documents, Warranties, Certifications,
Materials and Settings (deliberately unfiltered).

### Pure business-logic modules

Non-trivial maths (VAT/CIS calculations, invoice line totals, sector
split figures, due-date resolution, chaser step selection, PDF plan
snapping) lives in `src/lib/*-math.ts` or similarly-named pure modules —
no DB import, no Next import. This is what makes them usable from both
a Server Component/service **and** a Client Component (e.g. the quote
builder's live total preview), and independently testable via a bare
`node --experimental-strip-types` script instead of a test framework.
When a server-only helper (like `applyVat` in `src/lib/settings.ts`,
which imports `db`) has logic a Client Component also needs, duplicate
the pure calculation locally rather than importing the server file.

### PDF, email and document numbering

PDFs (`@react-pdf/renderer`, `src/lib/pdf/*.tsx`) always render fresh
from current data on every download/send — never served from a cached
file, even though some flows persist a cached copy to Supabase Storage
best-effort. Document numbers (`#Q-0000`, `#I-0000`, `#J-0000`) come
from `nextDocumentNumber()` in `src/lib/numbering.ts`, which increments
an atomic counter on `Organisation`.

### Cron jobs

Render has no free cron plan, so one paid Cron Job
(`premier-crm-daily-cron`) calls every cron-triggered route from
`scripts/run-crons.mjs`, each authenticated with a shared `x-cron-secret`
header and retried once (the free web service sleeps when idle). Add a
new daily job to that script's `main()`, not a new Render Cron Job.

## Deploying

Two Render services (`render.yaml`), both with `sync: false` secrets
set by hand in the dashboard — see `README.md` for the full list. The
database is Supabase Postgres, not a Render-managed database (`render.yaml`
deliberately has no `databases:` block). Deploy is: push to `main` →
Render runs `npm install && db:baseline && prisma migrate deploy &&
db:seed && npm run build`. `postinstall` runs `prisma generate` before
anything else, so a cached `node_modules` from a prior deploy never
leaves the Prisma Client stale relative to a schema change the current
commit's own seed script depends on.

## Conventions

- Commit messages must be **ASCII-only** — no curly quotes, em-dashes,
  or other non-ASCII characters; double hyphens (`--`) are used in
  place of em-dashes. This project's git commits go through GitHub
  Desktop's bundled git binary, which has previously failed on
  non-ASCII `-m` content. Draft a commit message to a scratch file and
  grep it for violations before committing with `git commit -F <file>`.
- Never push to `origin` without explicit user confirmation, even after
  a prior push was approved — each push is its own authorization.
  When the user says "push", push the work **to `main`** (merging the
  working branch in), not just to a feature branch -- Render auto-deploys
  `main`, and the owner has chosen to deploy straight from "push" rather
  than via a pull request. Still never push without that word.
- Large features are built and committed in named, numbered sections
  (e.g. "Phase 2A, section 3: PO / order numbers") with their own
  migration, verification, and commit — not as one giant commit — so
  each step is independently buildable and revertable.

## What's built

Rough chronological order (see `git log --oneline` for the full
history; no git tags mark milestones):

- **Milestones 0–13**: foundation/auth/branding → customers → lead
  capture & Kanban → AI enquiry photo analysis → quotes & online
  e-approval → jobs & calendar → job completion/materials/warranty/
  invoice → before/after galleries & document vault → automated
  marketing (reminders, AI writer) → dashboard charts & AI insights →
  AI natural-language search → customer portal → hardening/roles/GDPR
  → interactive job map & route planner.
- **Property & Room Tracker**: hotel groups, hotel properties, rooms,
  per-property work-log history.
- **Certifications tracker**: staff CSCS/DBS-style records with
  dashboard expiry alerts.
- **Materials**: catalogue, stock levels, usage reporting, spend.
- **Finance area**: read-only Accountant role, overview/invoices/
  outstanding/quotes & jobs/materials/VAT/CIS pages with CSV exports.
- **Drawings** (formerly "Measuring tool"): PDF plan viewer with scale
  calibration, snapping (endpoint/intersection/on-line), Shift
  straight-line lock, measurements list with undo, pinned notes, count
  items, worst-case materials estimate, a rate card (supporting length/
  count/materials pricing), magnifier + full undo/redo, multi-file
  marked-up PDF/image export, and quote/Word export from a takeoff.
- **Sector Phase 1**: a `Sector` (Domestic/Commercial) on every
  Customer/Enquiry/Quote/Job/Invoice with a hand-written backfill
  migration; a top-bar All/Domestic/Commercial filter cookie respected
  across most of the app; a "Domestic vs commercial" dashboard split
  card; sector colours on the calendar and map; per-sector
  `SectorDefaults` (quote terms, deposit %, invoice due days, warranty/
  reminder months, marketing-reminders toggle).
- **Phase 2A (commercial invoicing)**: `InvoicePayment` records with a
  derived payment status (never hand-set); `InvoiceLineItem`s
  (replacing a hardcoded job-price/deposit PDF layout) with a
  reconciling backfill migration; day-rate quoting with a
  below-minimum-metres-per-operative hint; PO/order numbers flowing
  quote→job→invoice with required-PO warnings; full CIS support
  (20/30/0% deduction rates, labour/materials split, a Finance → CIS
  page grouped by HMRC tax month, a VAT domestic-reverse-charge seam);
  per-customer payment terms (plain days or end-of-month) and
  off-by-default automated overdue-invoice chasers with editable
  per-sector email steps.
- **Phase 2B (Xero sync, optional)**: `XeroConnection` (AES-256-GCM
  encrypted tokens, refreshed under a row lock, never backed up), account/
  tax mapping (`XeroSettings`), contact matching (`Customer.xeroContactId`),
  idempotent invoice push (`Invoice.xeroInvoiceId` etc.), and payments
  back from Xero (`InvoicePayment.xeroPaymentId`, source XERO; CIS
  shortfall within GBP 1 recorded as `cisDeducted`, else flagged) via the
  `xero-sync` cron (runs before `invoice-chasers`; chasers skip linked
  invoices while sync is failing) and `XeroSyncLog`. Everything is gated
  by `isXeroLinked()` -- with no `XERO_*` env vars the app behaves as
  after Phase 2A. Code in `src/lib/xero/*` (pure, with `check-xero-*.mjs`)
  and `src/services/xero-*.service.ts`.
- **Phase 3 (crew and man-days)**: `User.isOperative` ("On the tools"),
  working weekdays / hours per man-day / bank holidays (GOV.UK, cached in
  `BankHolidayCache`, never breaks a page) on Settings -> Crew & working
  days, and `StaffAbsence` days off (`/days-off`). `JobBooking` (one row
  per operative per job per day, `userId` null = TBC) is the **source of
  truth** for scheduling: `Job.scheduledStart/End/technicianId` (now "the
  lead") are derived from it by `syncJobFromBookings()` in
  `src/services/booking.service.ts`, called after every booking change --
  never write those three fields directly. "Assigned to me" = lead or
  booked on any day (`assignedToUserWhere`). Job page Crew & days panel,
  per-operative-day calendar. `JobLabour` records who worked and for how
  long (completion step, Edit labour, My day Start/Finish); man-days =
  hours / `workingDayHours`; jobs without labour are excluded from
  figures, never back-filled. Crew metrics (GBP per man-day, utilisation,
  productivity) on the dashboard and Insights (per-operative = Admin
  only). `/my-day` is the operative phone view and the landing page for
  technician-only users. Pure modules: `crew-capacity.ts`,
  `crew-booking.ts`, `labour-math.ts`, `crew-metrics.ts`, each with a
  `check-*.mjs`.
- **Phase 4A (winning work)**: `FollowUp` (call/email/visit/other
  reminders on a customer/enquiry/quote/job/partner; snooze skips
  non-working days and bank holidays; `/follow-ups`, a dashboard card and
  My day). `LeadSource` (Settings -> Lead sources, Admin) on every
  enquiry, incl. an optional "How did you hear about us?" field on the
  public form (with a tradesperson-name box);
  `ReferralPartner` + `PartnerActivity` (`/partners`, auto thank-you and
  "gone quiet" follow-ups, created once only). Quote follow-ups:
  `Quote.sentAt/viewedAt`, per-sector steps in
  `SectorDefaults.quoteFollowUpSteps` (call step on, email steps off by
  default), `QuoteFollowUpLog` (one row per quote per step, so a step never
  runs twice), only quotes sent after `Organisation.quoteFollowUpsFrom`;
  a lost reason is required when marking a quote lost. Google review
  requests: `ReviewRequest` (one per job, tracked `/r/<token>` click, 7-day
  reminder, max one per customer per 12 months, only jobs completed after
  the sector was switched on; deliberately NO rating filter).
  `Customer.unsubscribedAt` / `smsStoppedAt` are the hard stops for every
  automatic message. Crons `quote-follow-ups` (also the quiet-partner
  check) and `review-requests` run after `invoice-chasers`. "Where work
  comes from" (Insights, `?wp=` period, plus a dashboard card) respects the
  sector switch; `/follow-ups`, `/partners` and the Marketing review stats
  are deliberately unfiltered. Pure modules: `follow-up-math.ts`,
  `lead-source.ts`, `quote-follow-up-math.ts`, `review-math.ts`,
  `work-source-math.ts`, each with a `check-*.mjs`.
- **Phase 4B (commercial outreach and tenders)**: `Prospect` (hotels, FMs,
  contractors...; links to a `HotelProperty`/`HotelGroup`/`Customer`/
  `ReferralPartner`, never duplicating them), `ProspectContact` (business
  details only; "Delete contact" erases the personal fields, activity
  summaries and follow-up titles) and `ProspectActivity` (every email,
  call, meeting, note and stage change). The email -> call rhythm is one
  pure function (`outreach-rules.ts`): logging an email creates a CALL
  `FollowUp` (`FollowUp.prospectId`, source OUTREACH) N working days later
  (Settings -> Outreach, default 3) and sets `Prospect.nextActionDate`;
  call outcomes give the next follow-up and *suggest* a stage (only a
  booked visit moves it). NOT_NOW hides a prospect until `notNowUntil`;
  the `quote-follow-ups` cron brings it back. `/outreach` board + list +
  CSV export, prospect page (quick log, templates copied or opened as
  mailto -- the CRM never emails prospects), convert to a commercial "Our
  outreach" enquiry (`Enquiry.prospectId`), hotel "Create prospect" and
  bulk add (advisory lock, no duplicates), CSV import with a duplicate check
  (`prospect-import.ts`), dashboard "Outreach this week" + optional weekly
  targets (`Organisation.outreachWeeklyTargets`) and last week's numbers in
  the Monday insight report. Tenders: `Enquiry.isTender/tenderDueAt/
  tenderSubmittedAt/tenderReference/tenderPortal`, auto-on for the TENDER
  lead source, one "Prepare tender" `FollowUp` (source TENDER) 5 working
  days before, live 7-day/2-day alerts in `alerts.service.ts`, dashboard
  "Tenders due", board badge + Tenders filter; "Mark submitted" stops it
  all. Insights: outreach funnel (cohort = first contacted in the period),
  by prospect type, days to won, tender win rate (`outreach-math.ts`).
  `/outreach` and the funnel ignore the sector switch (all commercial);
  tenders follow it. New `prospects` permission resource. Pure modules:
  `outreach-rules.ts`, `outreach-templates.ts`, `prospect-import.ts`,
  `outreach-math.ts`, `tender-math.ts`, each with a `check-*.mjs`.
