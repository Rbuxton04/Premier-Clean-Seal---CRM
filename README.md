# Premier Clean & Seal — CRM

AI-powered CRM and customer-lifecycle platform for Premier Clean & Seal, built to manage
the full journey: **enquiry → AI analysis → quote → job → completion → warranty → automated
yearly marketing → repeat customer**.

**All 13 core milestones are complete** (see below), plus the Drawings
plan-measuring tool, hotel & room tracking, a Domestic/Commercial split
across the whole app, and commercial invoicing (CIS, payment terms,
automated overdue reminders). See `docs/` for the schema-change process
and backup/restore steps.

## Brand

Colours are taken directly from the company logo:

| Token | Hex | Use |
|---|---|---|
| Slate | `#58606B` | Dark surfaces, sidebar family |
| Slate ink | `#2E333B` | Sidebar background |
| Silver | `#D9D9D9` | Text on dark |
| Plum | `#3C2263` | Primary accent (buttons, active nav, swoosh) |
| Plum bright | `#6A46A8` | Accent on dark mode |

Signature element: the logo's plum **swoosh**, redrawn as an animated SVG
(`src/components/shell/brand-swoosh.tsx`) under page titles and the wordmark.
Display font: Sora (matches the logo's geometric letterforms). Body: Inter.

## Getting started

Requirements: Node 20+, PostgreSQL (local, Docker, or Render).

```bash
npm install
cp .env.example .env        # fill in DATABASE_URL at minimum (a new, empty local database)
npx prisma db push          # creates the schema
npm run db:seed             # seeds Premier Clean & Seal org + product catalogue
npm run dev                 # http://localhost:3000
```

For any schema change after this point (including on an existing local
database), see [`docs/DATABASE_CHANGES.md`](docs/DATABASE_CHANGES.md) --
`prisma migrate dev` is not used in this project.

**No Clerk keys yet?** The app runs in *open dev mode* (a yellow badge shows in the top bar)
so you can explore immediately. To enable real sign-in: create a free app at clerk.com,
copy the two keys into `.env`, restart.

**No database yet?** The UI still loads — dashboard and settings show a "database not
connected" notice instead of crashing.

Quick local Postgres via Docker:

```bash
docker run --name premier-db -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=premier_crm -p 5432:5432 -d postgres:16
# DATABASE_URL="postgresql://postgres:dev@localhost:5432/premier_crm"
```

## Business settings (Settings page)

- **VAT** — off by default (not yet registered). When you register, tick the box and set the
  rate: every quote/invoice issued *after* that moment includes VAT; documents issued before
  are snapshotted and never change.
- **Default warranty** — months applied to each completed job (per-job override available).
- **Default reminder interval** — months until the automated marketing follow-up.
- **Numbering** — quote `#Q-0000`, invoice `#I-0000` (prefix + zeros = pad width). Counters
  increment atomically in `src/lib/numbering.ts`.

## Supabase Storage (photo/video uploads)

The public quote-request form and enquiry pipeline accept photos and videos, uploaded
directly to Supabase Storage (never proxied through the Render dyno). Until
`NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_STORAGE_BUCKET` are
set, the upload UI stays visible but uploads are skipped client-side — enquiries still
submit fine, just without attachments.

To switch it on:

1. In the Supabase dashboard: Project Settings → API for the project URL and secret key;
   Storage → create a bucket (private recommended — see `src/lib/storage/supabase.ts`).
2. Add to `.env` (and the Render dashboard): `NEXT_PUBLIC_SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`.
3. That's it — `presignUpload()` in `src/lib/storage/supabase.ts` already has the right
   shape (`{ uploadUrl, path }`), and the public form and `/api/uploads/presign` route call
   it as soon as `isSupabaseStorageConfigured()` returns true, no other code needs to change.
4. The bucket stays private — `getFileUrl()` mints short-lived signed URLs server-side for
   viewing, so nothing needs to be made publicly readable.

## Quotes & e-approval

Quotes are built in-app (`/quotes`), rendered as a branded PDF (`@react-pdf/renderer`,
`src/lib/pdf/quote-pdf.tsx`), and sent to the customer with a tokened approval link at
`/quote/[token]` — no login required, the token is the credential. Approving records a typed
name + IP as the electronic acceptance; this is a reasonable acceptance for a trade quote, not
a formal qualified e-signature service.

- **PDF generation always works**, Supabase Storage configured or not — the download routes
  render on demand. If storage is configured, `sendQuote()` also persists a copy to
  `quotes/<number>.pdf` via `uploadFile()` in `src/lib/storage/supabase.ts` and stores the
  path on `Quote.pdfUrl` as a cache.
- **Emailing needs `RESEND_API_KEY`.** Until it's set, "Send" still generates the approval
  token/link and marks the quote `SENT` — staff copy the link from the in-app banner instead of
  it being emailed. Add the key and `sendQuote()` starts emailing automatically, no other code
  changes. Set `EMAIL_FROM` to a verified address on the connected Resend domain (e.g.
  `Premier Clean & Seal <enquiries@premiercleanandseal.co.uk>`) — the domain must show
  "Verified" in the Resend dashboard (Domains) before sends from it will succeed. `EMAIL_REPLY_TO`
  is optional and routes customer replies to a normal inbox instead of the from-address.
- **Deposit payment is a stub.** The approval page shows the deposit amount with a disabled
  "Pay deposit" button — real card payment needs Stripe (or another PSP), a later milestone.

## Xero sync (Phase 2B, optional)

Invoices are created once, here, and appear in Xero without retyping;
payments reconciled in Xero flow back so status, chasers and revenue stay
right. Entirely optional: with no `XERO_*` variables set (or set but not
connected), the app behaves exactly as it did after Phase 2A -- no Xero
buttons or chips on invoices, manual payment recording works, and the
`xero-sync` cron answers `skipped: not connected`.

- **Env vars (web service only, never committed):** `XERO_CLIENT_ID`,
  `XERO_CLIENT_SECRET` (from the Xero app at developer.xero.com -> My Apps ->
  New app -> **Web app**), and `XERO_TOKEN_KEY` -- a random 32-byte key that
  encrypts the Xero tokens at rest (AES-256-GCM). Generate one with:

  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```

  Changing `XERO_TOKEN_KEY` later makes the saved tokens unreadable -- the
  settings card then asks for **Reconnect Xero**; nothing else is lost.
- **Redirect URI** on the Xero app must be exactly `${APP_URL}/api/xero/callback`
  (e.g. `https://app.premiercleanandseal.co.uk/api/xero/callback`).
- **Scopes requested** (Xero's granular scopes, required for apps created
  on or after 2 March 2026): `offline_access accounting.invoices
  accounting.payments.read accounting.contacts accounting.settings.read`.
- **Connect** in Settings -> Integrations (Admin only). Tokens are stored
  encrypted, never logged, never sent to the browser, and never written to
  a backup (see `docs/BACKUPS.md`).
- **Mapping** (Settings -> Integrations, once connected): the Xero sales
  account for labour lines and for materials lines (both default to the
  organisation's standard Sales account), the tax rate while not VAT
  registered (defaults to Xero's "No VAT"), the VAT and reverse-charge
  rates (owner's choice), Draft (default) or Approved, automatic on
  customer send (default) or manual, and an optional branding theme.
  Nothing is sent to Xero until the mapping has been saved once. Turning
  VAT registration on or off afterwards shows a "review the tax mapping"
  warning.
- **Contacts:** the first time a customer's invoice goes to Xero, the
  CRM searches Xero by email, then by name/company. A single exact match
  is linked automatically (noted in the audit log); several, or only
  similar ones, stop and ask (pick one or "Create new in Xero"); a new
  contact is only created when Xero has nothing similar. The customer page
  shows the linked contact with Change / Unlink.
- **Sending invoices:** an ACCREC invoice with the CRM's own number, the
  PO as Reference, issue/due dates, one line per CRM line (account by
  labour/materials, the mapped tax rate) and the deposit deduction as a
  negative line, as Draft or Approved per the mapping. CIS is never a
  line -- the invoice goes at full value and the deduction is recorded
  when payment comes back. Triggers: automatically on customer send
  (default), the Send to Xero button on the invoice page, or "Send
  selected to Xero" on the invoices list. Never sent twice: a linked
  invoice is updated or left alone, Xero is searched for the same number
  before a first create, and every create carries an Idempotency-Key.
- **After a push:** editing a CRM invoice whose Xero copy is still Draft
  updates the draft; if it's Approved/Paid, the invoice page warns
  "Changed in the CRM after it was approved in Xero" with Open in Xero.
  Voiding in the CRM deletes a Xero Draft, or asks the owner to void an
  approved one in Xero.
- **Link existing Xero invoices** (Settings -> Integrations, run once):
  matches unlinked CRM invoices to Xero invoices by number and contact,
  shows them for confirmation (only confident ones pre-ticked), and only
  sends unmatched old invoices if selected.
- **Payments back from Xero:** once an invoice is linked, Xero is the
  source of truth for its payments (bank reconciliation happens there).
  The invoice page shows "Payments come from Xero" with Sync now instead
  of Record payment / Mark paid (both are also refused server-side, and
  Xero-sourced payments can't be undone here). Payments, applied credit
  notes, overpayments and prepayments become payment rows with source
  XERO and the Xero ID (unique, so a re-sync never double counts); a
  payment deleted in Xero is soft-deleted here; status is re-derived the
  usual way. CIS: if a CIS invoice is settled in Xero for less than its
  total and the difference is within GBP 1 of the expected deduction, the
  difference is recorded as CIS deducted; any other short payment is
  flagged "Check CIS / short payment". Runs daily from the cron
  (`/api/cron/xero-sync`, before the chasers), from Sync now on
  Settings -> Integrations (which also lists the last 20 runs) and on an
  invoice, and quietly (at most every 5 minutes) when an invoice is
  opened. If a sync fails, the dashboard shows a red alert and the chasers
  skip every Xero-linked invoice until a sync succeeds.
- **Xero's own CIS settings:** if the organisation uses Xero's UK CIS
  features, the contractor contacts and organisation CIS settings are set
  up in Xero by the owner/accountant -- this app doesn't change them.
- **Plan:** Xero's free developer Starter plan (up to 5 connections) is
  enough for one business connecting its own organisation.

## Deploying to Render

The live setup is two Render services; `render.yaml` declares no database:

- **`premier-crm-m6y8`** (web service, free plan) — the app itself. Build:
  install deps, run the one-off migration baseline (see
  `docs/DATABASE_CHANGES.md`), apply pending migrations, seed, build.
- **`premier-crm-daily-cron`** (cron job, Starter plan — Render has no free
  cron plan) — fires once a day at 08:00 UTC and calls the backup,
  marketing-reminder, Xero payment sync (skipped until Xero is connected)
  invoice-chasers and quote-follow-ups endpoints every day (invoice
  chasers are a no-op until a sector's chasers are switched on in Settings;
  quote follow-ups add internal call reminders for unanswered quotes and
  only email customers once those steps are switched on in Settings ->
  Quote follow-ups; the same run also brings "Not now" outreach prospects
  back onto the board on their recontact date) and review-requests (nothing until a review link is
  saved and a sector is switched on in Settings -> Reviews),
  plus the weekly insights endpoint on Mondays (`scripts/run-crons.mjs`).

**The database is Supabase Postgres, not a Render database.** `render.yaml`
deliberately declares no `databases:` block and no `fromDatabase`
reference, so a Blueprint sync can never try to replace it with a new,
empty Render database.

These are set by hand in the Render dashboard (`sync: false` in
`render.yaml`, so a Blueprint sync proposes them but never overwrites an
existing value):
- Web service: `DATABASE_URL` (the Supabase connection string), `APP_URL`
  (this service's live URL), `CRON_SECRET` (a strong random value), plus
  Clerk/Supabase Storage/Resend/Mapbox/AI keys as described above.
- Cron job: `APP_URL` and `CRON_SECRET` — the **same** `CRON_SECRET` value
  as the web service, since the cron routes check requests against it.

Free-tier notes: the web service sleeps after ~15 min idle (first request
after that is slow — `scripts/run-crons.mjs` retries once to cover a cold
start); Supabase's own free-tier policy governs the database, not
Render's.

## Backups

Until on a paid Postgres plan with snapshots, run scheduled `pg_dump`s (a cron endpoint that
streams a dump to Supabase Storage arrives with the cron infrastructure in Milestone 8).
Restore drill:

```bash
pg_dump "$DATABASE_URL" > backup.sql
psql "$NEW_DATABASE_URL" < backup.sql
```

## Project structure

```
prisma/            schema (full domain model) + seed
src/app/(crm)/     authenticated CRM pages
src/app/sign-in/   Clerk sign-in
src/components/    shell (sidebar, topbar, swoosh) + ui primitives
src/lib/           db client, settings/VAT helper, document numbering, utils
src/lib/pdf/       branded PDF generators (@react-pdf/renderer)
src/lib/email/     Resend email seam
render.yaml        one-click Render blueprint
```

## Milestones

0 Foundation ✅ · 1 Customers ✅ · 2 Lead capture & Kanban ✅ · 3 AI enquiry
analysis ✅ · 4 Quotes & e-approval ✅ · 5 Jobs & calendar ✅ ·
6 Completion, materials & warranty ✅ · 7 Galleries & documents ✅ ·
8 Automated marketing ✅ · 9 Dashboard charts & insights ✅ ·
10 AI search ✅ · 11 Customer portal ✅ · 12 Hardening & GDPR ✅ ·
13 Job map & route planner ✅

Built since: a Property & Room Tracker (hotel groups/rooms/work-log
history), a Certifications tracker, a Materials catalogue, a Finance
area, the Drawings plan-measuring tool (scale calibration, snapping,
marked-up PDF export, rate card), Sector Phase 1 (Domestic/Commercial
on every record, a top-bar filter, per-sector defaults), and Phase 2A
commercial invoicing (payments, line items, day rates, PO numbers,
CIS, payment terms, automated chasers).
