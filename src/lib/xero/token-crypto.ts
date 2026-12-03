// Phase 2B, section 1 -- AES-256-GCM encryption of Xero tokens at rest,
// keyed by XERO_TOKEN_KEY. A fresh random 12-byte IV per value, so the
// same token encrypted twice never produces the same ciphertext; GCM's
// auth tag means a tampered or wrong-key value fails loudly rather than
// decrypting to garbage. Pure (node:crypto only) so
// scripts/check-xero-token-crypto.mjs can prove it directly.
//
// Stored format: "v1.<iv>.<tag>.<ciphertext>", each part base64url.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";

/** Accepts a 32-byte key as base64/base64url (43-44 chars) or hex (64 chars). Null if it isn't exactly 32 bytes. */
export function parseTokenKey(raw: string): Buffer | null {
  const trimmed = raw.trim();
  let key: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    key = Buffer.from(trimmed, "hex");
  } else if (/^[A-Za-z0-9+/_-]{43}={0,1}$/.test(trimmed)) {
    key = Buffer.from(trimmed.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  }
  return key && key.length === 32 ? key : null;
}

export function encryptToken(plaintext: string, key: Buffer): string {
  if (key.length !== 32) throw new Error("Token key must be 32 bytes.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptToken(stored: string, key: Buffer): string {
  const parts = stored.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) throw new Error("Unrecognised encrypted token format.");
  const [, ivB64, tagB64, ctB64] = parts;
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  // Throws "Unsupported state or unable to authenticate data" on a wrong
  // key or any tampering -- the caller treats that as "Reconnect Xero".
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]).toString("utf8");
}
