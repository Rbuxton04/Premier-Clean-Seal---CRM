import { NextResponse } from "next/server";
import { runDueChasers } from "@/services/chaser.service";

// Phase 2A, section 5. Same x-cron-secret pattern as /api/cron/marketing --
// a Render Cron Job POSTs here daily, after marketing (see
// scripts/run-crons.mjs). Off by default: nothing sends unless at least
// one sector has chasersEnabled switched on in Settings.
export async function POST(req: Request) {
  const provided = req.headers.get("x-cron-secret") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const expected = process.env.CRON_SECRET;

  if (!expected || provided !== expected) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runDueChasers();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("Invoice chasers cron failed", err);
    return NextResponse.json({ ok: false, message: "Cron run failed" }, { status: 500 });
  }
}
