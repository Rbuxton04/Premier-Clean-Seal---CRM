import { NextResponse } from "next/server";
import { runXeroSync } from "@/services/xero-sync.service";

// Phase 2B, section 5. Same x-cron-secret pattern as the other cron routes.
// scripts/run-crons.mjs calls this BEFORE /api/cron/invoice-chasers, so a
// customer who paid yesterday (recorded in Xero) is never chased today.
// Without Xero set up and connected it returns 200 "skipped: not connected"
// and does nothing. A failed sync returns 502 (so the cron log shows it);
// the chasers then skip every Xero-linked invoice until a sync succeeds.
export async function POST(req: Request) {
  const provided = req.headers.get("x-cron-secret") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const expected = process.env.CRON_SECRET;

  if (!expected || provided !== expected) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runXeroSync("CRON");
    if (result.skipped) return NextResponse.json({ ok: true, message: `skipped: ${result.skipped}` });
    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (err) {
    console.error("Xero sync cron failed", err instanceof Error ? err.message : "unknown error");
    return NextResponse.json({ ok: false, message: "Cron run failed" }, { status: 500 });
  }
}
