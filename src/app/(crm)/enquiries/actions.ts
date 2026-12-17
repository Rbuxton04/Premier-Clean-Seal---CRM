"use server";

import { revalidatePath } from "next/cache";
import { enquiryFieldsSchema, enquiryStageLabels, enquiryStages, enquirySourceSchema, tenderSchema, tenderSubmitSchema } from "@/validators/enquiry";
import { markTenderSubmitted, reopenTender, saveEnquiryTender } from "@/services/tender.service";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { aiAnalysisFieldsSchema } from "@/validators/ai-analysis";
import * as EnquiryService from "@/services/enquiry.service";
import * as AiService from "@/services/ai.service";
import type { RunAnalysisResult } from "@/services/ai.service";
import type { RecordActionResult } from "@/components/record-action-button";
import { writeAudit, actorContext } from "@/lib/audit";

export async function moveEnquiryAction(id: string, stage: string, index: number) {
  if (!(enquiryStages as readonly string[]).includes(stage)) throw new Error("Invalid stage");
  await EnquiryService.moveEnquiry(id, stage as (typeof enquiryStages)[number], index);
  revalidatePath("/enquiries");
}

export type FieldsFormState = { ok: boolean; message: string; errors?: Record<string, string> } | null;

function fieldErrors(e: import("zod").ZodError) {
  const errors: Record<string, string> = {};
  for (const issue of e.errors) errors[String(issue.path[0])] = issue.message;
  return errors;
}

export async function updateEnquiryFieldsAction(id: string, _prev: FieldsFormState, formData: FormData): Promise<FieldsFormState> {
  const parsed = enquiryFieldsSchema.safeParse({
    stage: formData.get("stage") || undefined,
    priority: formData.get("priority") || undefined,
    assignedToId: formData.get("assignedToId") || undefined,
    estimatedValue: formData.get("estimatedValue") || undefined,
    sector: formData.get("sector") || undefined,
  });
  if (!parsed.success) return { ok: false, message: "Please fix the errors below.", errors: fieldErrors(parsed.error) };

  const before = parsed.data.sector ? await EnquiryService.getEnquiry(id) : null;
  const { stage, ...fields } = parsed.data;
  await EnquiryService.updateEnquiryFields(id, fields);
  if (before && parsed.data.sector && before.sector !== parsed.data.sector) {
    const { userId, ip } = await actorContext();
    await writeAudit({
      userId, action: "UPDATE", resource: "enquiry.sector", resourceId: id,
      before: { sector: before.sector }, after: { sector: parsed.data.sector }, ip,
    });
  }
  if (stage) {
    const current = await EnquiryService.getEnquiry(id);
    if (current && current.stage !== stage) {
      // Changing stage here (rather than by dragging on the board) appends
      // to the end of the destination column — kanbanOrder stays consistent.
      await EnquiryService.moveEnquiry(id, stage, Number.MAX_SAFE_INTEGER);
    }
  }
  revalidatePath(`/enquiries/${id}`);
  revalidatePath("/enquiries");
  return { ok: true, message: "Saved" };
}

export async function linkToCustomerAction(enquiryId: string, customerId: string): Promise<RecordActionResult> {
  try {
    const result = await EnquiryService.convertToExistingCustomer(enquiryId, customerId);
    revalidatePath(`/enquiries/${enquiryId}`);
    revalidatePath("/enquiries");
    revalidatePath("/customers");
    return { ok: true, message: result.alreadyConverted ? "Already linked to a customer" : "Linked to customer" };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Failed to link enquiry to customer" };
  }
}

export async function createCustomerFromEnquiryAction(enquiryId: string): Promise<RecordActionResult> {
  try {
    const result = await EnquiryService.convertToNewCustomer(enquiryId);
    revalidatePath(`/enquiries/${enquiryId}`);
    revalidatePath("/enquiries");
    revalidatePath("/customers");
    return { ok: true, message: result.alreadyConverted ? "Already converted to a customer" : "Customer created" };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Failed to convert enquiry" };
  }
}

export async function runAiAnalysisAction(enquiryId: string): Promise<RunAnalysisResult> {
  const result = await AiService.runEnquiryAnalysis(enquiryId);
  revalidatePath(`/enquiries/${enquiryId}`);
  return result;
}

export type AiFieldsFormState = { ok: boolean; message: string } | null;

export async function updateAiAnalysisFieldsAction(enquiryId: string, _prev: AiFieldsFormState, formData: FormData): Promise<AiFieldsFormState> {
  const parsed = aiAnalysisFieldsSchema.safeParse({
    jobSummary: formData.get("jobSummary"),
    estimatedWork: formData.get("estimatedWork"),
    estimatedMetres: formData.get("estimatedMetres") || undefined,
    suggestedLabourHrs: formData.get("suggestedLabourHrs") || undefined,
    quoteNotes: formData.get("quoteNotes") || undefined,
    suggestedColours: formData.getAll("suggestedColours").map(String).filter(Boolean),
    suggestedProducts: formData.getAll("suggestedProducts").map(String).filter(Boolean),
    mould: formData.get("mould") === "on",
    missingSilicone: formData.get("missingSilicone") === "on",
    crackedSilicone: formData.get("crackedSilicone") === "on",
    waterIngress: formData.get("waterIngress") === "on",
    tileGaps: formData.get("tileGaps") === "on",
    groutCondition: formData.get("groutCondition") || undefined,
    cleanliness: formData.get("cleanliness") || undefined,
    safetyIssues: formData.get("safetyIssues") || undefined,
  });
  if (!parsed.success) return { ok: false, message: "Please fix the errors below." };

  const d = parsed.data;
  await AiService.updateAIAnalysisFields(enquiryId, {
    jobSummary: d.jobSummary,
    estimatedWork: d.estimatedWork,
    estimatedMetres: d.estimatedMetres ?? null,
    suggestedLabourHrs: d.suggestedLabourHrs ?? null,
    quoteNotes: d.quoteNotes || null,
    suggestedColours: d.suggestedColours,
    suggestedProducts: d.suggestedProducts.map((label) => ({ label })),
    findings: {
      mould: d.mould,
      missingSilicone: d.missingSilicone,
      crackedSilicone: d.crackedSilicone,
      waterIngress: d.waterIngress,
      tileGaps: d.tileGaps,
      groutCondition: d.groutCondition,
      cleanliness: d.cleanliness,
      safetyIssues: d.safetyIssues ? d.safetyIssues.split("\n").map((s) => s.trim()).filter(Boolean) : [],
    },
  });

  revalidatePath(`/enquiries/${enquiryId}`);
  return { ok: true, message: "Saved" };
}

// Phase 4A, section 2 -- the Source panel. Desk roles only.
export async function setEnquirySourceAction(id: string, input: unknown): Promise<RecordActionResult> {
  const user = await getCurrentUser();
  if (!user || !hasAnyRole(user, ["ADMIN", "OFFICE", "ESTIMATOR", "SALES"])) return { ok: false, message: "You can't change where an enquiry came from." };
  const parsed = enquirySourceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the source." };
  try {
    const { before, after } = await EnquiryService.setEnquirySource(id, parsed.data);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "UPDATE", resource: "enquiry.source", resourceId: id, before, after, ip });
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Could not save the source." };
  }
  revalidatePath(`/enquiries/${id}`);
  revalidatePath("/enquiries");
  revalidatePath("/partners");
  return { ok: true, message: "Source saved" };
}

// Phase 4B, section 4 -- tenders. Desk roles only, same as the Source panel.
async function tenderGuard() {
  const user = await getCurrentUser();
  return user && hasAnyRole(user, ["ADMIN", "OFFICE", "ESTIMATOR", "SALES"]) ? user : null;
}

function revalidateTender(id: string) {
  revalidatePath(`/enquiries/${id}`);
  revalidatePath("/enquiries");
  revalidatePath("/follow-ups");
  revalidatePath("/dashboard");
}

export async function saveTenderAction(id: string, input: unknown): Promise<RecordActionResult & { prepDate?: string | null }> {
  const user = await tenderGuard();
  if (!user) return { ok: false, message: "You can't change tender details." };
  const parsed = tenderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.errors[0]?.message ?? "Please check the tender details." };
  const enquiry = await EnquiryService.getEnquiry(id);
  if (!enquiry) return { ok: false, message: "Enquiry not found." };
  if (parsed.data.isTender && enquiry.sector !== "COMMERCIAL") return { ok: false, message: "Tenders are for commercial enquiries -- change the sector first." };
  const change = await saveEnquiryTender(id, parsed.data, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "enquiry.tender", resourceId: id, before: change.before, after: change.after, ip });
  revalidateTender(id);
  return { ok: true, message: parsed.data.isTender ? "Tender saved" : "No longer a tender", prepDate: change.prepFollowUp?.dueDate ?? null };
}

export async function markTenderSubmittedAction(id: string, input: unknown): Promise<RecordActionResult> {
  const user = await tenderGuard();
  if (!user) return { ok: false, message: "You can't change tender details." };
  const parsed = tenderSubmitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Choose the stage to move it to." };
  try {
    const r = await markTenderSubmitted(id, parsed.data.stage, user.id);
    const { userId, ip } = await actorContext();
    await writeAudit({ userId, action: "UPDATE", resource: "enquiry.tenderSubmitted", resourceId: id, before: { stage: r.fromStage }, after: { stage: r.toStage, tenderSubmittedAt: r.submittedAt }, ip });
    revalidateTender(id);
    return { ok: true, message: r.alreadySubmitted ? "Already marked submitted" : r.toStage === r.fromStage ? "Submitted -- stage unchanged" : `Submitted -- moved to ${enquiryStageLabels[r.toStage as keyof typeof enquiryStageLabels] ?? r.toStage}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Could not mark it submitted." };
  }
}

export async function reopenTenderAction(id: string): Promise<RecordActionResult> {
  const user = await tenderGuard();
  if (!user) return { ok: false, message: "You can't change tender details." };
  await reopenTender(id, user.id);
  const { userId, ip } = await actorContext();
  await writeAudit({ userId, action: "UPDATE", resource: "enquiry.tenderSubmitted", resourceId: id, after: { tenderSubmittedAt: null }, ip });
  revalidateTender(id);
  return { ok: true, message: "Marked as not submitted" };
}
