import { XERO_ACCOUNTING_API } from "@/lib/xero/config";
import { withRateLimitRetry } from "@/lib/xero/rate-limit-retry";
import { XeroReconnectRequiredError } from "@/lib/xero/token-refresh";
import { getActiveXeroConnection, getXeroAccessToken, type ActiveXeroConnection } from "@/services/xero-connection.service";

// Phase 2B -- the one place that calls Xero's Accounting API. Adds the
// Authorization and xero-tenant-id headers, retries once on a 401 with a
// forced token refresh, waits out minute/concurrency 429s (capped), and
// turns Xero's validation errors into one readable message. Never logs
// headers or bodies (they can carry tokens or customer data).

export class XeroNotConnectedError extends Error {
  constructor(message = "Xero isn't connected.") {
    super(message);
    this.name = "XeroNotConnectedError";
  }
}

export class XeroApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "XeroApiError";
    this.status = status;
  }
}

export type XeroRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  /** Incremental pulls -- Xero returns only records modified since this moment. */
  ifModifiedSince?: Date;
  /** Xero de-duplicates a POST/PUT that repeats the same key, so a retried create can never make a second copy. */
  idempotencyKey?: string;
  /** Run against this connection instead of looking up the active one (saves a query in loops). */
  connection?: ActiveXeroConnection;
};

/** Pulls the human-readable reason out of Xero's error body shapes. */
export function xeroErrorMessage(status: number, body: unknown): string {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    const messages: string[] = [];
    const elements = Array.isArray(b.Elements) ? b.Elements : [];
    for (const el of elements) {
      const errs = el && typeof el === "object" && Array.isArray((el as Record<string, unknown>).ValidationErrors)
        ? ((el as Record<string, unknown>).ValidationErrors as Array<Record<string, unknown>>)
        : [];
      for (const e of errs) if (typeof e.Message === "string") messages.push(e.Message);
    }
    if (messages.length > 0) return Array.from(new Set(messages)).join("; ");
    if (typeof b.Detail === "string") return b.Detail;
    if (typeof b.Message === "string") return b.Message;
    if (typeof b.Title === "string") return b.Title;
  }
  if (status === 429) return "Xero's rate limit was reached -- try again in a few minutes.";
  if (status === 403) return "Xero refused access -- the connection may be missing a permission (reconnect Xero).";
  if (status >= 500) return `Xero is having problems right now (HTTP ${status}) -- try again later.`;
  return `Xero request failed (HTTP ${status}).`;
}

function buildUrl(path: string, query?: XeroRequestOptions["query"]): string {
  const url = new URL(`${XERO_ACCOUNTING_API}${path.startsWith("/") ? path : `/${path}`}`);
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }
  return url.toString();
}

export async function xeroRequest<T>(path: string, options: XeroRequestOptions = {}): Promise<T> {
  const connection = options.connection ?? (await getActiveXeroConnection());
  if (!connection) throw new XeroNotConnectedError();

  const url = buildUrl(path, options.query);
  const method = options.method ?? "GET";

  const send = (accessToken: string) =>
    withRateLimitRetry(() => {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${accessToken}`,
        "xero-tenant-id": connection.tenantId,
        Accept: "application/json",
      };
      if (options.body !== undefined) headers["Content-Type"] = "application/json";
      if (options.ifModifiedSince) headers["If-Modified-Since"] = options.ifModifiedSince.toUTCString();
      if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
      return fetch(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
    });

  let token = await getXeroAccessToken(connection.id);
  let { response } = await send(token);
  if (response.status === 401) {
    token = await getXeroAccessToken(connection.id, token);
    ({ response } = await send(token));
    if (response.status === 401) throw new XeroReconnectRequiredError();
  }

  if (response.status === 304) {
    // Not modified since If-Modified-Since -- an empty result, not an error.
    return {} as T;
  }

  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!response.ok) throw new XeroApiError(response.status, xeroErrorMessage(response.status, json));
  return (json ?? {}) as T;
}

/** A short, safe message for any error thrown while talking to Xero -- for xeroSyncError, lastError and toasts. */
export function describeXeroError(err: unknown): string {
  if (err instanceof XeroReconnectRequiredError) return "Reconnect Xero -- the saved authorisation has expired or been revoked.";
  if (err instanceof XeroNotConnectedError) return err.message;
  if (err instanceof XeroApiError) return err.message;
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) return "Xero didn't answer in time -- try again.";
  if (err instanceof Error && /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN/i.test(err.message)) return "Couldn't reach Xero -- check the connection and try again.";
  if (err instanceof Error) return err.message.slice(0, 300);
  return "Something went wrong talking to Xero.";
}
