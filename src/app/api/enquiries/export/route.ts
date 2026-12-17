import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyRole } from "@/lib/permissions";
import { getSectorFilter } from "@/lib/sector-filter";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { enquiryStageLabels } from "@/validators/enquiry";
import { dateToUkWallTime } from "@/lib/crew-booking";

// Phase 4A, section 2 -- enquiries as CSV, with where each came from
// (source, partner, referring customer, the tradesperson's name as given).
// Respects the top-bar sector switch, like the other exports.
export const dynamic = "force-dynamic";

function csvEscape(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser().catch(() => null);
  if (!hasAnyRole(user, ["ADMIN", "OFFICE", "ESTIMATOR", "SALES", "READONLY"])) {
    return NextResponse.json({ message: "You can't export enquiries." }, { status: 403 });
  }
  const sector = await getSectorFilter();
  const rows = await db.enquiry.findMany({
    where: { organisationId: ORG_ID, ...(sector ? { sector } : {}) },
    select: {
      createdAt: true, name: true, company: true, postcode: true, sector: true, stage: true, estimatedValue: true, referrerName: true,
      isTender: true, tenderDueAt: true, tenderSubmittedAt: true, tenderReference: true, tenderPortal: true,
      leadSource: { select: { name: true, kind: true } },
      referralPartner: { select: { name: true, company: true } },
      referredByCustomer: { select: { name: true } },
      customer: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const headers = ["Date", "Name", "Company", "Postcode", "Sector", "Stage", "Estimated value", "Lead source", "Source kind", "Referral partner", "Referred by customer", "Tradesperson (as given)", "Customer record", "Tender", "Tender due", "Tender reference", "Tender portal", "Tender submitted"];
  const body = rows.map((r) => [
    r.createdAt.toLocaleDateString("en-GB"),
    r.name,
    r.company ?? "",
    r.postcode,
    r.sector,
    enquiryStageLabels[r.stage as keyof typeof enquiryStageLabels] ?? r.stage,
    r.estimatedValue != null ? Number(r.estimatedValue).toFixed(2) : "",
    r.leadSource?.name ?? "Unknown",
    r.leadSource?.kind ?? "",
    r.referralPartner ? `${r.referralPartner.name}${r.referralPartner.company ? ` (${r.referralPartner.company})` : ""}` : "",
    r.referredByCustomer?.name ?? "",
    r.referrerName ?? "",
    r.customer?.name ?? "",
    r.isTender ? "Yes" : "",
    r.tenderDueAt ? `${dateToUkWallTime(r.tenderDueAt).date} ${dateToUkWallTime(r.tenderDueAt).time}` : "",
    r.tenderReference ?? "",
    r.tenderPortal ?? "",
    r.tenderSubmittedAt ? dateToUkWallTime(r.tenderSubmittedAt).date : "",
  ]);
  const csv = [headers, ...body].map((row) => row.map(csvEscape).join(",")).join("\r\n");
  return new NextResponse(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="enquiries.csv"` },
  });
}
