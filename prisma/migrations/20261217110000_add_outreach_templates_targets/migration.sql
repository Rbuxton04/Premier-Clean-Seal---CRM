-- Phase 4B, section 3: Settings -> Outreach email templates (copied into the
-- owner's own mailbox, never sent by the CRM) and optional weekly targets.
-- Both nullable: null = the built-in templates / no targets. Additive only.

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "outreachTemplates" JSONB,
ADD COLUMN     "outreachWeeklyTargets" JSONB;

