import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ORG_ID } from "@/lib/settings";
import { readXeroEnv, xeroConfigProblem } from "@/lib/xero/config";
import { encryptToken, decryptToken } from "@/lib/xero/token-crypto";
import {
  getValidAccessToken, XeroReconnectRequiredError,
  type StoredTokens, type TokenStore, type LockedTokenTx,
} from "@/lib/xero/token-refresh";
import {
  refreshTokens, revokeRefreshToken, deleteConnection,
  type XeroTokenResponse, type XeroTenantConnection,
} from "@/lib/xero/oauth";

// Phase 2B, section 1 -- the only writer of XeroConnection. Tokens are
// decrypted only inside this file and only for as long as one request
// needs them; nothing here ever returns a token to a caller other than
// getXeroAccessToken (used by xero-api.service.ts for the Authorization
// header), and nothing logs one.

export type XeroPendingTenant = { connectionId: string; tenantId: string; tenantName: string | null };

export type XeroConnectionState = "not-configured" | "not-connected" | "choose-organisation" | "connected" | "needs-reconnect";

/** Everything the settings card shows -- no token, ever. */
export type XeroConnectionSummary = {
  id: string;
  tenantId: string | null;
  tenantName: string | null;
  scopes: string | null;
  connectedAt: Date;
  connectedByName: string | null;
  lastSyncAt: Date | null;
  lastError: string | null;
  needsReconnect: boolean;
  pendingTenants: XeroPendingTenant[];
};

export type XeroStatus = {
  state: XeroConnectionState;
  configProblem: string | null;
  connection: XeroConnectionSummary | null;
};

/** The active connection a sync/push runs against. */
export type ActiveXeroConnection = { id: string; tenantId: string; tenantName: string | null; lastSyncAt: Date | null };

const activeWhere = { organisationId: ORG_ID, disconnectedAt: null } satisfies Prisma.XeroConnectionWhereInput;

async function findActiveRow() {
  return db.xeroConnection.findFirst({ where: activeWhere, orderBy: { createdAt: "desc" } });
}

function parsePendingTenants(value: Prisma.JsonValue | null): XeroPendingTenant[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return [];
    const o = v as Record<string, unknown>;
    if (typeof o.connectionId !== "string" || typeof o.tenantId !== "string") return [];
    return [{ connectionId: o.connectionId, tenantId: o.tenantId, tenantName: typeof o.tenantName === "string" ? o.tenantName : null }];
  });
}

export async function getXeroStatus(): Promise<XeroStatus> {
  const configProblem = xeroConfigProblem();
  const row = await findActiveRow();

  let connection: XeroConnectionSummary | null = null;
  if (row) {
    const connectedBy = row.connectedById
      ? await db.user.findUnique({ where: { id: row.connectedById }, select: { name: true } })
      : null;
    connection = {
      id: row.id,
      tenantId: row.tenantId,
      tenantName: row.tenantName,
      scopes: row.scopes,
      connectedAt: row.connectedAt,
      connectedByName: connectedBy?.name ?? null,
      lastSyncAt: row.lastSyncAt,
      lastError: row.lastError,
      needsReconnect: row.needsReconnect,
      pendingTenants: parsePendingTenants(row.pendingTenants),
    };
  }

  let state: XeroConnectionState;
  if (configProblem) state = "not-configured";
  else if (!row) state = "not-connected";
  else if (!row.tenantId) state = "choose-organisation";
  else if (row.needsReconnect || !row.refreshTokenEnc) state = "needs-reconnect";
  else state = "connected";

  return { state, configProblem, connection };
}

/**
 * True when Xero is set up and an organisation has been picked -- i.e. the
 * point from which invoices show Xero chips/buttons and linked invoices
 * take their payments from Xero. Still true while a reconnect is needed
 * (the link itself still stands; pushes and syncs just fail loudly with a
 * "Reconnect Xero" message until it's fixed), false when Xero was never
 * set up or has been disconnected -- the app then behaves exactly as it
 * did after Phase 2A.
 */
export async function isXeroLinked(): Promise<boolean> {
  if (!readXeroEnv()) return false;
  const row = await db.xeroConnection.findFirst({ where: { ...activeWhere, tenantId: { not: null } }, select: { id: true } });
  return Boolean(row);
}

/** The connection to push/sync against, or null when there isn't a usable one. */
export async function getActiveXeroConnection(): Promise<ActiveXeroConnection | null> {
  if (!readXeroEnv()) return null;
  const row = await findActiveRow();
  if (!row || !row.tenantId || !row.refreshTokenEnc) return null;
  return { id: row.id, tenantId: row.tenantId, tenantName: row.tenantName, lastSyncAt: row.lastSyncAt };
}

/**
 * Called from the OAuth callback once the code has been exchanged. Only one
 * active connection per organisation: any other active row is disconnected
 * (tokens wiped) in the same transaction. One organisation returned ->
 * connected straight away; several -> saved as "choose an organisation".
 */
export async function saveAuthorisedConnection(
  tokens: XeroTokenResponse,
  tenants: XeroTenantConnection[],
  userId: string | null
): Promise<{ id: string; needsChoice: boolean }> {
  const env = readXeroEnv();
  if (!env) throw new Error("Xero isn't set up.");
  if (tenants.length === 0) throw new Error("No Xero organisation was authorised -- tick an organisation on Xero's consent screen.");

  const single = tenants.length === 1 ? tenants[0] : null;
  const pending: XeroPendingTenant[] = tenants.map((t) => ({ connectionId: t.id, tenantId: t.tenantId, tenantName: t.tenantName }));

  const created = await db.$transaction(async (tx) => {
    await tx.xeroConnection.updateMany({
      where: activeWhere,
      data: { disconnectedAt: new Date(), disconnectedById: userId, accessTokenEnc: null, refreshTokenEnc: null },
    });
    return tx.xeroConnection.create({
      data: {
        organisationId: ORG_ID,
        xeroConnectionId: single?.id ?? null,
        tenantId: single?.tenantId ?? null,
        tenantName: single?.tenantName ?? null,
        pendingTenants: single ? undefined : (pending as unknown as Prisma.InputJsonValue),
        accessTokenEnc: encryptToken(tokens.accessToken, env.tokenKey),
        refreshTokenEnc: encryptToken(tokens.refreshToken, env.tokenKey),
        expiresAt: new Date(Date.now() + tokens.expiresInSeconds * 1000),
        scopes: tokens.scope || null,
        connectedById: userId,
      },
      select: { id: true },
    });
  });
  return { id: created.id, needsChoice: !single };
}

/** The Admin picked one of several organisations. The others' connections are removed at Xero (best effort) so they don't use up the plan's connection allowance. */
export async function chooseXeroTenant(tenantId: string): Promise<{ tenantName: string | null }> {
  const row = await findActiveRow();
  if (!row || row.tenantId) throw new Error("There's no organisation choice waiting.");
  const pending = parsePendingTenants(row.pendingTenants);
  const chosen = pending.find((p) => p.tenantId === tenantId);
  if (!chosen) throw new Error("That organisation wasn't one of the choices.");

  await db.xeroConnection.update({
    where: { id: row.id },
    data: { tenantId: chosen.tenantId, tenantName: chosen.tenantName, xeroConnectionId: chosen.connectionId, pendingTenants: Prisma.DbNull },
  });

  const others = pending.filter((p) => p.tenantId !== tenantId);
  if (others.length > 0) {
    try {
      const token = await getXeroAccessToken(row.id);
      for (const o of others) await deleteConnection(token, o.connectionId);
    } catch {
      // Best effort -- an unused extra connection is harmless beyond the allowance count.
    }
  }
  return { tenantName: chosen.tenantName };
}

/**
 * Disconnect: removes this app's connection at Xero and revokes the
 * refresh token (both best effort -- a refused call still disconnects
 * here), wipes both tokens, and keeps the row (and every invoice/payment
 * link) as history. Linked invoices keep their xeroInvoiceId, so a later
 * reconnect to the same organisation picks them straight back up.
 */
export async function disconnectXero(userId: string | null): Promise<{ revokedAtXero: boolean }> {
  const row = await findActiveRow();
  if (!row) return { revokedAtXero: false };
  const env = readXeroEnv();

  let revokedAtXero = false;
  if (env && row.refreshTokenEnc) {
    try {
      if (row.xeroConnectionId && row.accessTokenEnc) {
        const token = await getXeroAccessToken(row.id).catch(() => null);
        if (token) await deleteConnection(token, row.xeroConnectionId);
      }
      const fresh = await db.xeroConnection.findUnique({ where: { id: row.id }, select: { refreshTokenEnc: true } });
      if (fresh?.refreshTokenEnc) {
        revokedAtXero = await revokeRefreshToken(decryptToken(fresh.refreshTokenEnc, env.tokenKey));
      }
    } catch {
      revokedAtXero = false;
    }
  }

  await db.xeroConnection.update({
    where: { id: row.id },
    data: { disconnectedAt: new Date(), disconnectedById: userId, accessTokenEnc: null, refreshTokenEnc: null, expiresAt: null },
  });
  return { revokedAtXero };
}

export async function recordXeroConnectionError(connectionId: string, message: string | null): Promise<void> {
  await db.xeroConnection.update({ where: { id: connectionId }, data: { lastError: message } });
}

export async function markXeroSynced(connectionId: string, at: Date): Promise<void> {
  await db.xeroConnection.update({ where: { id: connectionId }, data: { lastSyncAt: at, lastError: null } });
}

// ---------------------------------------------------------------------------
// The token helper's production store: a Postgres row lock.
// ---------------------------------------------------------------------------

function decodeRow(
  row: { accessTokenEnc: string | null; refreshTokenEnc: string | null; expiresAt: Date | null; disconnectedAt: Date | null } | null,
  key: Buffer
): StoredTokens | null {
  if (!row || row.disconnectedAt || !row.accessTokenEnc || !row.refreshTokenEnc) return null;
  try {
    return {
      accessToken: decryptToken(row.accessTokenEnc, key),
      refreshToken: decryptToken(row.refreshTokenEnc, key),
      expiresAt: row.expiresAt ?? new Date(0),
    };
  } catch {
    // Wrong/rotated XERO_TOKEN_KEY or a corrupted value -- unrecoverable
    // without a fresh authorisation.
    return null;
  }
}

const tokenSelect = { accessTokenEnc: true, refreshTokenEnc: true, expiresAt: true, disconnectedAt: true } as const;

function prismaTokenStore(connectionId: string, key: Buffer): TokenStore {
  return {
    async peek() {
      const row = await db.xeroConnection.findUnique({ where: { id: connectionId }, select: tokenSelect });
      return decodeRow(row, key);
    },
    async withLock<T>(fn: (tx: LockedTokenTx) => Promise<T>): Promise<T> {
      // markNeedsReconnect is called just before the helper throws, which
      // rolls the transaction back -- so the mark is applied after the
      // rollback instead, outside the transaction.
      let reconnectMessage: string | null = null;
      try {
        return await db.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "XeroConnection" WHERE "id" = ${connectionId} FOR UPDATE`;
            return fn({
              async load() {
                const row = await tx.xeroConnection.findUnique({ where: { id: connectionId }, select: tokenSelect });
                return decodeRow(row, key);
              },
              async save(tokens) {
                await tx.xeroConnection.update({
                  where: { id: connectionId },
                  data: {
                    accessTokenEnc: encryptToken(tokens.accessToken, key),
                    refreshTokenEnc: encryptToken(tokens.refreshToken, key),
                    expiresAt: tokens.expiresAt,
                    needsReconnect: false,
                  },
                });
              },
              async markNeedsReconnect(message) {
                reconnectMessage = message;
              },
            });
          },
          // The refresh is one HTTPS call to Xero made while holding the lock.
          { maxWait: 30_000, timeout: 45_000 }
        );
      } catch (err) {
        if (reconnectMessage) {
          await db.xeroConnection.update({ where: { id: connectionId }, data: { needsReconnect: true, lastError: reconnectMessage } });
        }
        throw err;
      }
    },
  };
}

/**
 * The one way to get an access token. Refreshes (and saves the rotated
 * refresh token) under a row lock when it's within two minutes of expiry,
 * or when a request just came back 401 with rejectedAccessToken.
 */
export async function getXeroAccessToken(connectionId: string, rejectedAccessToken?: string): Promise<string> {
  const env = readXeroEnv();
  if (!env) throw new XeroReconnectRequiredError("Xero isn't set up.");
  const store = prismaTokenStore(connectionId, env.tokenKey);
  const peeked = await store.peek();
  if (!peeked) {
    // Present-but-undecryptable tokens (e.g. XERO_TOKEN_KEY was changed)
    // need a reconnect, same as an expired refresh token.
    const row = await db.xeroConnection.findUnique({ where: { id: connectionId }, select: { refreshTokenEnc: true, disconnectedAt: true } });
    if (row?.refreshTokenEnc && !row.disconnectedAt) {
      await db.xeroConnection.update({
        where: { id: connectionId },
        data: { needsReconnect: true, lastError: "The saved Xero authorisation can't be read (XERO_TOKEN_KEY changed?) -- reconnect Xero." },
      });
    }
    throw new XeroReconnectRequiredError();
  }
  return getValidAccessToken(store, refreshTokens, { rejectedAccessToken });
}
