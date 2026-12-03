// Standalone proof of src/lib/xero/token-refresh.ts (Phase 2B, section 1)
// -- the one Xero token helper. Proves, without Xero or a database:
//   * a fresh token is returned without refreshing;
//   * an expiring token is refreshed and the ROTATED refresh token saved;
//   * concurrent callers (cron + "Sync now") refresh exactly once and
//     never lose the newest refresh token;
//   * a 401 forces one refresh, but not if someone already replaced it;
//   * invalid_grant marks the connection "needs reconnect";
//   * a network error does NOT mark it, and leaves the tokens untouched.
// The fake Xero below behaves like the real one: every refresh rotates the
// refresh token and the previous one stops working.
// Run with: node --experimental-strip-types scripts/check-xero-token-refresh.mjs
import { getValidAccessToken, XeroInvalidGrantError, XeroReconnectRequiredError } from "../src/lib/xero/token-refresh.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const NOW = new Date("2026-12-03T08:00:00Z");
const now = () => NOW;
const inMinutes = (m) => new Date(NOW.getTime() + m * 60_000);

/** In-memory stand-in for the XeroConnection row + SELECT ... FOR UPDATE. */
function makeStore(initial, { useLock = true } = {}) {
  let row = initial ? { ...initial } : null;
  let needsReconnect = null;
  let chain = Promise.resolve();
  const saves = [];
  const tx = {
    load: async () => { await sleep(1); return row ? { ...row } : null; },
    save: async (t) => { await sleep(1); row = { ...t }; saves.push({ ...t }); },
    markNeedsReconnect: async (m) => { needsReconnect = m; },
  };
  return {
    peek: async () => (row ? { ...row } : null),
    withLock(fn) {
      if (!useLock) return fn(tx);
      const run = chain.then(() => fn(tx));
      chain = run.catch(() => {});
      return run;
    },
    get row() { return row; },
    get saves() { return saves; },
    get needsReconnect() { return needsReconnect; },
  };
}

/** Fake Xero token endpoint: rotates on every use; a spent refresh token answers invalid_grant. */
function makeXero(validRefreshToken, { delayMs = 20 } = {}) {
  let valid = validRefreshToken;
  let n = 0;
  const calls = [];
  return {
    refresh: async (rt) => {
      calls.push(rt);
      await sleep(delayMs);
      if (rt !== valid) throw new XeroInvalidGrantError();
      n += 1;
      valid = `rt-${n}`;
      return { accessToken: `at-${n}`, refreshToken: valid, expiresInSeconds: 1800 };
    },
    get calls() { return calls; },
    get valid() { return valid; },
  };
}

// --- 1. fresh token: no refresh --------------------------------------------
{
  const store = makeStore({ accessToken: "at-0", refreshToken: "rt-0", expiresAt: inMinutes(20) });
  const xero = makeXero("rt-0");
  const token = await getValidAccessToken(store, xero.refresh, { now });
  check("fresh: returns the stored access token", token === "at-0", token);
  check("fresh: no refresh call", xero.calls.length === 0, xero.calls.length);
}

// --- 2. expiring: refresh + rotation saved -------------------------------------
{
  const store = makeStore({ accessToken: "at-0", refreshToken: "rt-0", expiresAt: inMinutes(1) }); // inside the 2-min skew
  const xero = makeXero("rt-0");
  const token = await getValidAccessToken(store, xero.refresh, { now });
  check("expiring: refreshed", xero.calls.length === 1 && xero.calls[0] === "rt-0", JSON.stringify(xero.calls));
  check("expiring: returns the new access token", token === "at-1", token);
  check("rotation saved: store now holds the NEW refresh token", store.row.refreshToken === "rt-1", store.row.refreshToken);
  check("rotation saved: and it's the one Xero currently accepts", store.row.refreshToken === xero.valid, `${store.row.refreshToken} vs ${xero.valid}`);
  check("rotation saved: expiresAt = now + expires_in", store.row.expiresAt.getTime() === inMinutes(30).getTime(), store.row.expiresAt.toISOString());

  // A second refresh later uses the rotated token, not the original.
  const later = () => inMinutes(29);
  const token2 = await getValidAccessToken(store, xero.refresh, { now: later });
  check("second refresh spends the rotated token (rt-1), not rt-0", xero.calls[1] === "rt-1", JSON.stringify(xero.calls));
  check("second refresh: newest token saved again", store.row.refreshToken === "rt-2" && token2 === "at-2", `${store.row.refreshToken} ${token2}`);
}

// --- 3. concurrent: cron + Sync now at the same moment --------------------------
{
  const store = makeStore({ accessToken: "at-0", refreshToken: "rt-0", expiresAt: inMinutes(-5) });
  const xero = makeXero("rt-0");
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => getValidAccessToken(store, xero.refresh, { now })));
  const values = results.map((r) => (r.status === "fulfilled" ? r.value : `ERR:${r.reason?.message}`));
  check("concurrent (5 callers): all succeed", results.every((r) => r.status === "fulfilled"), JSON.stringify(values));
  check("concurrent: exactly ONE refresh call reached Xero", xero.calls.length === 1, JSON.stringify(xero.calls));
  check("concurrent: everyone got the same new access token", values.every((v) => v === "at-1"), JSON.stringify(values));
  check("concurrent: newest refresh token kept", store.row.refreshToken === xero.valid, `${store.row.refreshToken} vs ${xero.valid}`);
  check("concurrent: connection NOT marked for reconnect", store.needsReconnect === null, store.needsReconnect);
}

// --- 3b. the same race WITHOUT the lock loses the token (shows why the lock exists) --
{
  const store = makeStore({ accessToken: "at-0", refreshToken: "rt-0", expiresAt: inMinutes(-5) }, { useLock: false });
  const xero = makeXero("rt-0");
  await Promise.allSettled([getValidAccessToken(store, xero.refresh, { now }), getValidAccessToken(store, xero.refresh, { now })]);
  check("control (no lock): two refreshes reach Xero and one is refused", xero.calls.length === 2 && store.needsReconnect !== null, `${xero.calls.length} calls, needsReconnect=${store.needsReconnect}`);
}

// --- 4. 401 with a rejected token: forced refresh, once ------------------------
{
  const store = makeStore({ accessToken: "at-0", refreshToken: "rt-0", expiresAt: inMinutes(25) });
  const xero = makeXero("rt-0");
  const token = await getValidAccessToken(store, xero.refresh, { now, rejectedAccessToken: "at-0" });
  check("401: forces a refresh even though expiry looks fine", xero.calls.length === 1 && token === "at-1", `${xero.calls.length} ${token}`);

  // A second caller that also saw the 401 on at-0, arriving after the refresh, reuses at-1.
  const token2 = await getValidAccessToken(store, xero.refresh, { now, rejectedAccessToken: "at-0" });
  check("401: a second caller with the same stale token reuses the replacement", xero.calls.length === 1 && token2 === "at-1", `${xero.calls.length} ${token2}`);

  // Concurrent 401s.
  const store2 = makeStore({ accessToken: "at-0", refreshToken: "rt-0", expiresAt: inMinutes(25) });
  const xero2 = makeXero("rt-0");
  const both = await Promise.all([1, 2, 3].map(() => getValidAccessToken(store2, xero2.refresh, { now, rejectedAccessToken: "at-0" })));
  check("401 concurrent: one refresh, same token for all", xero2.calls.length === 1 && both.every((t) => t === "at-1"), `${xero2.calls.length} ${both}`);
}

// --- 5. invalid_grant: needs reconnect -------------------------------------------
{
  const store = makeStore({ accessToken: "at-0", refreshToken: "rt-dead", expiresAt: inMinutes(-1) });
  const xero = makeXero("rt-something-else");
  let err = null;
  try { await getValidAccessToken(store, xero.refresh, { now }); } catch (e) { err = e; }
  check("invalid_grant: throws XeroReconnectRequiredError", err instanceof XeroReconnectRequiredError, err?.name);
  check("invalid_grant: connection marked needs-reconnect", typeof store.needsReconnect === "string", store.needsReconnect);
  check("invalid_grant: stored tokens not overwritten", store.saves.length === 0, store.saves.length);
}

// --- 6. network error: NOT a reconnect -------------------------------------------
{
  const store = makeStore({ accessToken: "at-0", refreshToken: "rt-0", expiresAt: inMinutes(-1) });
  const flaky = async () => { throw new Error("fetch failed: ECONNRESET"); };
  let err = null;
  try { await getValidAccessToken(store, flaky, { now }); } catch (e) { err = e; }
  check("network error: rethrown as-is", err?.message?.includes("ECONNRESET") && !(err instanceof XeroReconnectRequiredError), err?.message);
  check("network error: not marked for reconnect", store.needsReconnect === null, store.needsReconnect);
  check("network error: refresh token kept for the next try", store.row.refreshToken === "rt-0", store.row.refreshToken);
}

// --- 7. no connection ---------------------------------------------------------------
{
  const store = makeStore(null);
  let err = null;
  try { await getValidAccessToken(store, async () => ({}), { now }); } catch (e) { err = e; }
  check("not connected: XeroReconnectRequiredError", err instanceof XeroReconnectRequiredError, err?.name);
}

if (failed) {
  console.log("\nFAILED");
  process.exit(1);
}
console.log("\nAll token-refresh checks passed.");
