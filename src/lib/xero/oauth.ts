// Phase 2B, section 1 -- the raw OAuth 2.0 calls (authorisation code flow
// for a web app). Server-only by use (reads XERO_CLIENT_SECRET), but no
// DB access: xero-connection.service.ts owns storing what these return.
// Every fetch is cache: "no-store" -- Next 14 caches GET fetches by
// default in some server contexts, which must never happen here.

import {
  XERO_AUTHORIZE_URL, XERO_TOKEN_URL, XERO_REVOKE_URL, XERO_CONNECTIONS_URL, XERO_SCOPES,
  readXeroEnv, type XeroEnv,
} from "./config";
import { XeroInvalidGrantError, type RefreshedTokens } from "./token-refresh";

export type XeroTokenResponse = RefreshedTokens & { scope: string };

export type XeroTenantConnection = {
  /** The connection's own id -- used to remove it (DELETE /connections/{id}). */
  id: string;
  tenantId: string;
  tenantType: string;
  tenantName: string | null;
};

function requireEnv(): XeroEnv {
  const env = readXeroEnv();
  if (!env) throw new Error("Xero isn't set up -- XERO_CLIENT_ID, XERO_CLIENT_SECRET and XERO_TOKEN_KEY must all be set.");
  return env;
}

function basicAuth(env: XeroEnv): string {
  return `Basic ${Buffer.from(`${env.clientId}:${env.clientSecret}`).toString("base64")}`;
}

export function buildAuthorizeUrl(redirectUri: string, state: string): string {
  const env = requireEnv();
  const params = new URLSearchParams({
    response_type: "code",
    client_id: env.clientId,
    redirect_uri: redirectUri,
    scope: XERO_SCOPES.join(" "),
    state,
  });
  return `${XERO_AUTHORIZE_URL}?${params.toString()}`;
}

async function postTokenEndpoint(form: Record<string, string>): Promise<XeroTokenResponse> {
  const env = requireEnv();
  const res = await fetch(XERO_TOKEN_URL, {
    method: "POST",
    headers: { Authorization: basicAuth(env), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(form).toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // fall through -- handled below
  }
  if (!res.ok) {
    // Never include the request body (it carries the code/refresh token)
    // or the response body beyond Xero's own error code in what we throw.
    const code = typeof json.error === "string" ? json.error : `HTTP ${res.status}`;
    if (code === "invalid_grant") throw new XeroInvalidGrantError();
    throw new Error(`Xero token request failed: ${code}`);
  }
  if (typeof json.access_token !== "string" || typeof json.refresh_token !== "string") {
    throw new Error("Xero token response was missing a token.");
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresInSeconds: typeof json.expires_in === "number" ? json.expires_in : 1800,
    scope: typeof json.scope === "string" ? json.scope : "",
  };
}

export function exchangeCode(code: string, redirectUri: string): Promise<XeroTokenResponse> {
  return postTokenEndpoint({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
}

export function refreshTokens(refreshToken: string): Promise<XeroTokenResponse> {
  return postTokenEndpoint({ grant_type: "refresh_token", refresh_token: refreshToken });
}

/** Revokes the refresh token, which removes every connection it authorised. Best effort -- returns false rather than throwing. */
export async function revokeRefreshToken(refreshToken: string): Promise<boolean> {
  try {
    const env = requireEnv();
    const res = await fetch(XERO_REVOKE_URL, {
      method: "POST",
      headers: { Authorization: basicAuth(env), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refreshToken }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function listConnections(accessToken: string): Promise<XeroTenantConnection[]> {
  const res = await fetch(XERO_CONNECTIONS_URL, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Couldn't list Xero organisations (HTTP ${res.status}).`);
  const rows = (await res.json()) as Array<Record<string, unknown>>;
  return rows
    .map((r) => ({
      id: String(r.id ?? ""),
      tenantId: String(r.tenantId ?? ""),
      tenantType: String(r.tenantType ?? ""),
      tenantName: typeof r.tenantName === "string" ? r.tenantName : null,
    }))
    .filter((c) => c.id && c.tenantId && c.tenantType === "ORGANISATION");
}

/** Removes one connection (one organisation) for this app. Best effort. */
export async function deleteConnection(accessToken: string, connectionId: string): Promise<boolean> {
  try {
    const res = await fetch(`${XERO_CONNECTIONS_URL}/${encodeURIComponent(connectionId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}
