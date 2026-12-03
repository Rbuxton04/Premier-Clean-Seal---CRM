// Standalone proof of src/lib/xero/rate-limit-retry.ts (Phase 2B) -- how a
// Xero 429 is handled: wait Retry-After and retry (capped), but never wait
// out a daily-limit 429 inside a request. No network, no real sleeping.
// Run with: node --experimental-strip-types scripts/check-xero-rate-limit.mjs
import { withRateLimitRetry, parseRetryAfterSeconds } from "../src/lib/xero/rate-limit-retry.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}

function res(status, headers = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { status, headers: { get: (n) => h[n.toLowerCase()] ?? null } };
}
function sequence(...responses) {
  let i = 0;
  const fn = async () => responses[Math.min(i++, responses.length - 1)];
  fn.calls = () => i;
  return fn;
}
function sleeper() {
  const waits = [];
  const fn = async (ms) => { waits.push(ms); };
  fn.waits = waits;
  return fn;
}

check("parseRetryAfterSeconds: '7' -> 7", parseRetryAfterSeconds("7") === 7, parseRetryAfterSeconds("7"));
check("parseRetryAfterSeconds: null -> null", parseRetryAfterSeconds(null) === null, "null");
check("parseRetryAfterSeconds: junk -> null", parseRetryAfterSeconds("soon") === null, parseRetryAfterSeconds("soon"));

{
  const f = sequence(res(200));
  const s = sleeper();
  const out = await withRateLimitRetry(f, { sleep: s });
  check("200: returned straight away, no wait", out.response.status === 200 && out.retries === 0 && s.waits.length === 0, JSON.stringify(out));
}
{
  const f = sequence(res(429, { "Retry-After": "3", "X-Rate-Limit-Problem": "minute" }), res(200));
  const s = sleeper();
  const out = await withRateLimitRetry(f, { sleep: s });
  check("minute 429: waits Retry-After (3s) then succeeds", out.response.status === 200 && s.waits[0] === 3000 && out.retries === 1, JSON.stringify({ waits: s.waits, out }));
}
{
  const f = sequence(res(429, { "Retry-After": "1", "X-Rate-Limit-Problem": "concurrent" }), res(429, { "Retry-After": "1" }), res(200));
  const s = sleeper();
  const out = await withRateLimitRetry(f, { sleep: s });
  check("concurrent 429 twice: retried twice, then OK", out.response.status === 200 && out.retries === 2 && f.calls() === 3, JSON.stringify(out));
}
{
  const f = sequence(res(429, { "Retry-After": "1" }));
  const s = sleeper();
  const out = await withRateLimitRetry(f, { sleep: s, maxRetries: 3 });
  check("always 429: gives up after the cap (3 retries = 4 calls)", out.response.status === 429 && out.gaveUpReason === "max-retries" && f.calls() === 4, JSON.stringify({ out, calls: f.calls() }));
}
{
  const f = sequence(res(429, { "Retry-After": "3600", "X-Rate-Limit-Problem": "day" }), res(200));
  const s = sleeper();
  const out = await withRateLimitRetry(f, { sleep: s });
  check("daily-limit 429: not retried, no wait", out.gaveUpReason === "day-limit" && s.waits.length === 0 && f.calls() === 1, JSON.stringify(out));
}
{
  const f = sequence(res(429, { "Retry-After": "300", "X-Rate-Limit-Problem": "minute" }), res(200));
  const s = sleeper();
  const out = await withRateLimitRetry(f, { sleep: s, maxWaitSeconds: 60 });
  check("Retry-After longer than the cap: gives up rather than wait 5 minutes", out.gaveUpReason === "wait-too-long" && s.waits.length === 0, JSON.stringify(out));
}
{
  const f = sequence(res(429), res(429), res(200));
  const s = sleeper();
  const out = await withRateLimitRetry(f, { sleep: s });
  check("no Retry-After header: short growing backoff (1s, 2s)", out.response.status === 200 && s.waits[0] === 1000 && s.waits[1] === 2000, JSON.stringify(s.waits));
}
{
  const f = sequence(res(500));
  const out = await withRateLimitRetry(f, { sleep: sleeper() });
  check("500: not a rate limit -- returned as-is for the caller", out.response.status === 500 && out.retries === 0, JSON.stringify(out));
}

if (failed) {
  console.log("\nFAILED");
  process.exit(1);
}
console.log("\nAll rate-limit checks passed.");
