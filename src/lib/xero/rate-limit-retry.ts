// Phase 2B -- Xero rate limits (per organisation: 60 calls/minute, a daily
// cap, and 5 in flight at once). On HTTP 429 Xero sends Retry-After (in
// seconds) and X-Rate-Limit-Problem ("minute", "day" or "concurrent").
// This wraps one request: on a minute/concurrent 429 it waits Retry-After
// and tries again, at most maxRetries times and never waiting longer than
// maxWaitSeconds in one go; a daily-limit 429 is returned straight away
// (waiting hours inside a web request or cron call is pointless -- the
// next day's sync picks it up). Pure: the fetch and the sleep are
// injected, so scripts/check-xero-rate-limit.mjs proves it without Xero.

export type ResponseLike = { status: number; headers: { get(name: string): string | null } };

export type RetryOptions = {
  maxRetries?: number;
  maxWaitSeconds?: number;
  sleep?: (ms: number) => Promise<void>;
};

export type RetryOutcome<T> = { response: T; retries: number; gaveUpReason: "day-limit" | "wait-too-long" | "max-retries" | null };

export function parseRetryAfterSeconds(value: string | null): number | null {
  if (value == null) return null;
  const n = Number(value.trim());
  if (Number.isFinite(n) && n >= 0) return n;
  // Retry-After may also be an HTTP date.
  const when = Date.parse(value);
  if (Number.isNaN(when)) return null;
  return Math.max(0, Math.ceil((when - Date.now()) / 1000));
}

export async function withRateLimitRetry<T extends ResponseLike>(doFetch: () => Promise<T>, options: RetryOptions = {}): Promise<RetryOutcome<T>> {
  const maxRetries = options.maxRetries ?? 3;
  const maxWait = options.maxWaitSeconds ?? 60;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let retries = 0;
  for (;;) {
    const response = await doFetch();
    if (response.status !== 429) return { response, retries, gaveUpReason: null };

    const problem = response.headers.get("x-rate-limit-problem")?.toLowerCase() ?? null;
    if (problem === "day") return { response, retries, gaveUpReason: "day-limit" };
    if (retries >= maxRetries) return { response, retries, gaveUpReason: "max-retries" };

    // No Retry-After at all: back off a little, growing each time.
    const wait = parseRetryAfterSeconds(response.headers.get("retry-after")) ?? 2 ** retries;
    if (wait > maxWait) return { response, retries, gaveUpReason: "wait-too-long" };

    await sleep(Math.max(1, wait) * 1000);
    retries += 1;
  }
}
