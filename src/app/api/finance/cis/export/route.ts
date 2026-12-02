import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canViewFinance } from "@/lib/permissions";
import { getCisLedger, buildCisCsv } from "@/services/cis.service";

// Phase 2A, section 4.7. Same role-check pattern as the other finance
// export routes -- this sits outside the (crm) layout's guard.
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser().catch(() => null);
  if (!(await canViewFinance(user?.roles))) {
    return NextResponse.json({ message: "Finance is restricted to Admin, Office, and Accountant roles." }, { status: 403 });
  }

  const rows = await getCisLedger();
  const csv = buildCisCsv(rows);

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="cis-ledger.csv"`,
    },
  });
}
