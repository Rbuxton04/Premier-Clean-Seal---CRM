"use server";

import { revalidatePath } from "next/cache";
import type { ZodError } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { writeAudit, actorContext } from "@/lib/audit";
import type { ImportRow } from "@/lib/prospect-import";
import { importDecisionsSchema, importRowsSchema } from "@/validators/prospect";
import { importProspects, previewProspectImport, type ImportPreviewRow, type ImportResult } from "@/services/prospect-import.service";

// Phase 4B, section 3 -- CSV import. Needs prospects:create.

function rowError(err: ZodError, rows: unknown): string {
  const issue = err.errors[0];
  if (!issue) return "Check the file and try again.";
  const idx = typeof issue.path[0] === "number" ? issue.path[0] : null;
  const line = idx != null && Array.isArray(rows) ? (rows[idx] as { line?: number } | undefined)?.line : null;
  const field = issue.path.slice(1).join(".");
  return `${line ? `Line ${line}` : "A row"}${field ? ` (${field})` : ""}: ${issue.message}`;
}

export async function previewProspectImportAction(rows: unknown): Promise<{ ok: true; preview: ImportPreviewRow[] } | { ok: false; message: string }> {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "prospects", "create"))) return { ok: false, message: "You can't import prospects." };
  const parsed = importRowsSchema.safeParse(rows);
  if (!parsed.success) return { ok: false, message: rowError(parsed.error, rows) };
  return { ok: true, preview: await previewProspectImport(parsed.data as ImportRow[]) };
}

export async function importProspectsAction(rows: unknown, decisions: unknown, fileName: string): Promise<{ ok: true; result: ImportResult } | { ok: false; message: string }> {
  const user = await getCurrentUser();
  if (!user || !(await can(user.roles, "prospects", "create"))) return { ok: false, message: "You can't import prospects." };
  const parsedRows = importRowsSchema.safeParse(rows);
  if (!parsedRows.success) return { ok: false, message: rowError(parsedRows.error, rows) };
  const parsedDecisions = importDecisionsSchema.safeParse(decisions);
  if (!parsedDecisions.success || parsedDecisions.data.length !== parsedRows.data.length) return { ok: false, message: "Choose add, merge or skip for every row." };
  const result = await importProspects(parsedRows.data as ImportRow[], parsedDecisions.data, user.id);
  const { userId, ip } = await actorContext();
  // Counts and the file name only -- no contact details in the audit log.
  await writeAudit({ userId, action: "CREATE", resource: "prospect.import", resourceId: null, after: { file: String(fileName).slice(0, 120), rows: parsedRows.data.length, added: result.added, linked: result.linked, merged: result.merged, skipped: result.skipped }, ip });
  revalidatePath("/outreach", "layout");
  return { ok: true, result };
}
