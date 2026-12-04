import { NextResponse } from "next/server";
import { runReviewRequests } from "@/services/review-request.service";

// Phase 4A, section 5. Same x-cron-secret pattern as the other cron routes;
// called daily by scripts/run-crons.mjs after quote-follow-ups. Sends
// nothing until a review link is saved and a sector is switched on in
// Settings -> Reviews.
export async function POST(req: Request) {
  const provided = req.headers.get("x-cron-secret") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const expected = process.env.CRON_SECRET;

  if (!expected || provided !== expected) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runReviewRequests();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("Review requests cron failed", err);
    return NextResponse.json({ ok: false, message: "Cron run failed" }, { status: 500 });
  }
}
