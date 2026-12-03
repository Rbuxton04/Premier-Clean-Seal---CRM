import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/permissions";
import { appUrl } from "@/lib/url";
import { isXeroConfigured, xeroRedirectUri } from "@/lib/xero/config";
import { buildAuthorizeUrl } from "@/lib/xero/oauth";
import { XERO_STATE_COOKIE, XERO_STATE_MAX_AGE_SECONDS, stateCookieOptions } from "../state-cookie";

export const dynamic = "force-dynamic";

// Phase 2B, section 1 -- "Connect Xero" / "Reconnect": Admin only. Starts
// the authorisation code flow with a random state that the callback must
// see again (CSRF protection for the callback).
export async function GET(): Promise<NextResponse> {
  const base = appUrl();
  try {
    await requireAdmin();
  } catch {
    return NextResponse.redirect(`${base}/settings?xero=admin-only`);
  }
  if (!isXeroConfigured()) {
    return NextResponse.redirect(`${base}/settings/integrations?xero=not-configured`);
  }

  const state = randomBytes(32).toString("base64url");
  const res = NextResponse.redirect(buildAuthorizeUrl(xeroRedirectUri(base), state));
  res.cookies.set(XERO_STATE_COOKIE, state, stateCookieOptions(XERO_STATE_MAX_AGE_SECONDS));
  return res;
}
