// Phase 2B, section 1 -- the Xero "seam" (see CLAUDE.md): every Xero
// feature checks isXeroConfigured() first and quietly no-ops when the
// three env vars aren't all set, so the app builds and runs exactly as it
// did after Phase 2A until the owner adds them in Render.
//
// No DB, no Next imports -- safe from a route handler, a service, or a
// check script alike.

import { parseTokenKey } from "./token-crypto";

/** Xero's OAuth 2.0 endpoints (identity.xero.com issuer; authorize lives on login.xero.com). */
export const XERO_AUTHORIZE_URL = "https://login.xero.com/identity/connect/authorize";
export const XERO_TOKEN_URL = "https://identity.xero.com/connect/token";
export const XERO_REVOKE_URL = "https://identity.xero.com/connect/revocation";
export const XERO_CONNECTIONS_URL = "https://api.xero.com/connections";
export const XERO_ACCOUNTING_API = "https://api.xero.com/api.xro/2.0";

/**
 * Granular scopes (required for Xero apps created on or after 2 March
 * 2026 -- the old broad accounting.transactions scope isn't available to
 * them). Only what this integration actually uses:
 *  - offline_access          refresh tokens, so the daily cron works unattended
 *  - accounting.invoices     create/update/delete-draft invoices; also covers CreditNotes (read on sync)
 *  - accounting.payments.read  read payments, overpayments, prepayments on sync -- never written
 *  - accounting.contacts     search, link, and create customers' contacts
 *  - accounting.settings.read  chart of accounts, tax rates, branding themes for the mapping dropdowns
 * No openid/profile/email: "connected by" is the CRM's own signed-in user.
 */
export const XERO_SCOPES = [
  "offline_access",
  "accounting.invoices",
  "accounting.payments.read",
  "accounting.contacts",
  "accounting.settings.read",
] as const;

export type XeroEnv = { clientId: string; clientSecret: string; tokenKey: Buffer };

/** Reads and validates the three XERO_* env vars. Null if any is missing or the key isn't a valid 32-byte key. */
export function readXeroEnv(env: Record<string, string | undefined> = process.env): XeroEnv | null {
  const clientId = env.XERO_CLIENT_ID?.trim();
  const clientSecret = env.XERO_CLIENT_SECRET?.trim();
  const rawKey = env.XERO_TOKEN_KEY?.trim();
  if (!clientId || !clientSecret || !rawKey) return null;
  const tokenKey = parseTokenKey(rawKey);
  if (!tokenKey) return null;
  return { clientId, clientSecret, tokenKey };
}

export function isXeroConfigured(): boolean {
  return readXeroEnv() !== null;
}

/** Why Xero isn't usable yet, for the settings card and readiness page -- never includes a secret's value. */
export function xeroConfigProblem(env: Record<string, string | undefined> = process.env): string | null {
  const missing = ["XERO_CLIENT_ID", "XERO_CLIENT_SECRET", "XERO_TOKEN_KEY"].filter((k) => !env[k]?.trim());
  if (missing.length > 0) return `Not set: ${missing.join(", ")}.`;
  if (!parseTokenKey(env.XERO_TOKEN_KEY!.trim())) return "XERO_TOKEN_KEY isn't a 32-byte key (base64 or 64 hex characters).";
  return null;
}

export function xeroRedirectUri(appUrl: string): string {
  return `${appUrl}/api/xero/callback`;
}

/** Deep link that opens an invoice in Xero's web app (the user must be signed in to that organisation). */
export function xeroInvoiceUrl(xeroInvoiceId: string): string {
  return `https://go.xero.com/AccountsReceivable/View.aspx?InvoiceID=${encodeURIComponent(xeroInvoiceId)}`;
}

export function xeroContactUrl(xeroContactId: string): string {
  return `https://go.xero.com/Contacts/View/${encodeURIComponent(xeroContactId)}`;
}
