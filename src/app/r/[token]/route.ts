import { NextResponse } from "next/server";
import { recordReviewClick } from "@/services/review-request.service";

// Phase 4A, section 5 -- the link in a review request. Records the first
// click, then sends the customer straight to the owner's review link. No
// rating question in between (no review gating). Public, authorised by the
// unguessable token alone.
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { token: string } }) {
  const token = params.token.slice(0, 100);
  const target = await recordReviewClick(token).catch((err) => {
    console.error("Review click failed", err);
    return null;
  });
  if (!target) return new NextResponse("This link isn't available any more. Thank you for thinking of us!", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return NextResponse.redirect(target, 302);
}
