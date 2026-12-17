import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prospectStageLabels, prospectTypeLabels } from "@/lib/outreach-rules";
import { listProspects } from "@/services/prospect.service";
import { filtersFrom } from "@/app/(crm)/outreach/filters";

// Phase 4B, section 3 -- prospects as CSV, with the same filters as the board
// (type, region, owner, needs action, search). Business contact details only.
export const dynamic = "force-dynamic";

function csvCell(value: string | number): string {
  let s = String(value);
  // A name imported from someone else's spreadsheet could start with "=" --
  // prefix it so Excel shows it as text rather than running it as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser().catch(() => null);
  if (!user || !(await can(user.roles, "prospects", "read"))) {
    return NextResponse.json({ message: "You can't export prospects." }, { status: 403 });
  }
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const { cards } = await listProspects(filtersFrom(sp));
  const headers = ["Prospect", "Type", "Stage", "Town", "Region", "Postcode", "Rooms", "Estimated annual value", "Primary contact", "Contact role", "Contact phone", "Contact email", "Last contact", "Next action", "Not now until", "Owner", "Source", "Added"];
  const body = cards.map((c) => [
    c.name,
    prospectTypeLabels[c.type],
    prospectStageLabels[c.stage],
    c.town ?? "",
    c.region ?? "",
    c.postcode ?? "",
    c.rooms ?? "",
    c.estimatedAnnualValue != null ? c.estimatedAnnualValue.toFixed(2) : "",
    c.primaryContact?.name ?? "",
    c.primaryContact?.role ?? "",
    c.primaryContact?.phone ?? "",
    c.primaryContact?.email ?? "",
    c.lastContact?.date ?? "",
    c.nextActionDate ?? "",
    c.notNowUntil ?? "",
    c.ownerName ?? "",
    c.source ?? "",
    c.createdAt.toISOString().slice(0, 10),
  ]);
  const csv = [headers, ...body].map((row) => row.map(csvCell).join(",")).join("\r\n");
  return new NextResponse(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="prospects.csv"` },
  });
}
