// Phase 2B, section 1 -- the ONE token helper. Returns a valid access
// token, refreshing first when it's within a couple of minutes of expiry.
//
// Xero rotates the refresh token on every use, so two refreshes racing
// each other (the 08:00 cron and someone pressing Sync now) would each
// spend the same refresh token, and whichever saved second could
// overwrite the newer token with a dead one -- leaving the connection
// needing a manual reconnect. So the refresh path runs inside the store's
// withLock (in production: a Postgres transaction holding SELECT ... FOR
// UPDATE on the connection row), and RE-READS the tokens once it holds
// the lock: if someone else refreshed while we waited, we just use theirs.
//
// Pure: no DB, no fetch -- the store and the refresh call are injected,
// which is what lets scripts/check-xero-token-refresh.mjs prove the
// rotation-saved and concurrent-refresh-safe properties without Xero or a
// database. xero-connection.service.ts supplies the real implementations.

export type StoredTokens = { accessToken: string; refreshToken: string; expiresAt: Date };
export type RefreshedTokens = { accessToken: string; refreshToken: string; expiresInSeconds: number };

export type LockedTokenTx = {
  load(): Promise<StoredTokens | null>;
  save(tokens: StoredTokens): Promise<void>;
  markNeedsReconnect(message: string): Promise<void>;
};

export type TokenStore = {
  /** Unlocked read for the fast path -- may be momentarily stale, which is fine: anything near expiry goes through the locked path. */
  peek(): Promise<StoredTokens | null>;
  withLock<T>(fn: (tx: LockedTokenTx) => Promise<T>): Promise<T>;
};

/** Thrown when Xero refuses the refresh token (expired after its idle lifetime, revoked, or the app was disconnected in Xero). */
export class XeroReconnectRequiredError extends Error {
  constructor(message = "Xero needs reconnecting -- the saved authorisation has expired or been revoked.") {
    super(message);
    this.name = "XeroReconnectRequiredError";
  }
}

/** Thrown by the injected refresh function when Xero answers invalid_grant. Anything else (network, 5xx) is a plain Error and does NOT mark the connection for reconnect. */
export class XeroInvalidGrantError extends Error {
  constructor(message = "invalid_grant") {
    super(message);
    this.name = "XeroInvalidGrantError";
  }
}

export type TokenHelperOptions = {
  now?: () => Date;
  /** Refresh this many seconds before the stored expiry. */
  skewSeconds?: number;
  /** After a 401 with this access token: refresh even if the expiry says it's still fine -- unless another caller already replaced it. */
  rejectedAccessToken?: string;
};

function isFresh(tokens: StoredTokens, now: Date, skewSeconds: number): boolean {
  return tokens.expiresAt.getTime() - skewSeconds * 1000 > now.getTime();
}

export async function getValidAccessToken(
  store: TokenStore,
  refresh: (refreshToken: string) => Promise<RefreshedTokens>,
  options: TokenHelperOptions = {}
): Promise<string> {
  const now = options.now ?? (() => new Date());
  const skew = options.skewSeconds ?? 120;
  const rejected = options.rejectedAccessToken;

  const peeked = await store.peek();
  if (!peeked) throw new XeroReconnectRequiredError("Xero isn't connected.");
  if (!rejected && isFresh(peeked, now(), skew)) return peeked.accessToken;

  return store.withLock(async (tx) => {
    const current = await tx.load();
    if (!current) throw new XeroReconnectRequiredError("Xero isn't connected.");

    // Someone else refreshed while we were waiting for the lock.
    const replacedSinceRejection = rejected !== undefined && current.accessToken !== rejected;
    if (replacedSinceRejection || (!rejected && isFresh(current, now(), skew))) {
      return current.accessToken;
    }

    let next: RefreshedTokens;
    try {
      next = await refresh(current.refreshToken);
    } catch (err) {
      if (err instanceof XeroInvalidGrantError) {
        await tx.markNeedsReconnect("Xero refused the saved authorisation -- reconnect Xero.");
        throw new XeroReconnectRequiredError();
      }
      throw err;
    }

    // Save the NEW refresh token before returning anything -- the old one
    // is now spent (Xero allows a short grace period for retrying a lost
    // response, but never rely on it).
    await tx.save({
      accessToken: next.accessToken,
      refreshToken: next.refreshToken,
      expiresAt: new Date(now().getTime() + next.expiresInSeconds * 1000),
    });
    return next.accessToken;
  });
}
