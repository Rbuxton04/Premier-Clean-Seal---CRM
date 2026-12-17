import { NextResponse } from "next/server";
import { runQuoteFollowUps } from "@/services/quote-follow-up.service";
import { runQuietPartnerCheck } from "@/services/partner.service";
import { runProspectRecontactCheck } from "@/services/prospect.service";

// Phase 4A, section 4. Same x-cron-secret pattern as the other cron routes;
// called daily by scripts/run-crons.mjs after invoice-chasers. Step 1 of the
// schedule only adds an internal call reminder; the customer emails (steps
// 2 and 3) are off until switched on in Settings -> Quote follow-ups.
// Also runs the Phase 4A section 3 gone-quiet referral partner check (it
// never duplicates, so running it here and on the Partners page is safe),
// and the Phase 4B "not now" recontact step: prospects whose recontact date
// has come move back to Contacted (contacts nobody -- the follow-up made
// when they were marked "not now" is the reminder to call).
export async function POST(req: Request) {
  const provided = req.headers.get("x-cron-secret") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const expected = process.env.CRON_SECRET;

  if (!expected || provided !== expected) {
    return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runQuoteFollowUps();
    const partners = await runQuietPartnerCheck().catch((err) => {
      console.error("Quiet partner check failed", err);
      return { created: 0, quiet: 0, failed: true };
    });
    const prospects = await runProspectRecontactCheck().catch((err) => {
      console.error("Prospect recontact check failed", err);
      return { returned: 0, failed: true };
    });
    return NextResponse.json({ ok: true, ...result, quietPartners: partners, prospectsBack: prospects });
  } catch (err) {
    console.error("Quote follow-ups cron failed", err);
    return NextResponse.json({ ok: false, message: "Cron run failed" }, { status: 500 });
  }
}
