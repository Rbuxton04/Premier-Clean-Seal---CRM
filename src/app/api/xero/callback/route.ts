import { timingSafeEqual } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/permissions";
import { appUrl } from "@/lib/url";
import { writeAudit } from "@/lib/audit";
import { isXeroConfigured, xeroRedirectUri } from "@/lib/xero/config";
import { exchangeCode, listConnections } from "@/lib/xero/oauth";
import { saveAuthorisedConnection } from "@/services/xero-connection.service";
import { XERO_STATE_COOKIE, stateCookieOptions } from "../state-cookie";

export const dynamic = "force-dynamic";

function sameState(a: string | undefined | null, b: string | undefined | null): boolean {
  if (!a || !b) return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

// Phase 2B, section 1 -- Xero redirects here (`${APP_URL}/api/xero/callback`,
// the redirect URI registered on the Xero app) after the Admin approves.
// Checks state against the cookie, exchanges the code, lists the
// authorised organisations, and saves the connection (encrypted). Nothing
// token-related is ever put in a redirect URL or a log line.
export async function GET(req: NextRequest): Promise<NextResponse> {
  const base = appUrl();
  const back = (code: string) => {
    const res = NextResponse.redirect(`${base}/settings/integrations?xero=${encodeURIComponent(code)}`);
    res.cookies.set(XERO_STATE_COOKIE, "", stateCookieOptions(0));
    return res;
  };

  const params = req.nextUrl.searchParams;
  const expectedState = req.cookies.get(XERO_STATE_COOKIE)?.value;
  if (!sameState(params.get("state"), expectedState)) return back("state-mismatch");
  if (params.get("error")) return back(params.get("error") === "access_denied" ? "cancelled" : "auth-error");

  let user;
  try {
    user = await requireAdmin();
  } catch {
    return back("admin-only");
  }
  if (!isXeroConfigured()) return back("not-configured");

  const code = params.get("code");
  if (!code) return back("auth-error");

  try {
    const tokens = await exchangeCode(code, xeroRedirectUri(base));
    const tenants = await listConnections(tokens.accessToken);
    if (tenants.length === 0) return back("no-organisation");
    const saved = await saveAuthorisedConnection(tokens, tenants, user.id);
    await writeAudit({
      userId: user.id,
      action: "CONNECT",
      resource: "xero.connection",
      resourceId: saved.id,
      after: { organisations: tenants.map((t) => t.tenantName), needsChoice: saved.needsChoice, scopes: tokens.scope },
    });
    return back(saved.needsChoice ? "choose" : "connected");
  } catch (err) {
    console.error("[xero] connect callback failed:", err instanceof Error ? err.message : "unknown error");
    return back("auth-error");
  }
}
