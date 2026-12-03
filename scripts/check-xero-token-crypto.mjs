// Standalone proof of src/lib/xero/token-crypto.ts (Phase 2B, section 1)
// -- AES-256-GCM token encryption at rest. Pure, node:crypto only.
// Run with: node --experimental-strip-types scripts/check-xero-token-crypto.mjs
import { randomBytes } from "node:crypto";
import { parseTokenKey, encryptToken, decryptToken } from "../src/lib/xero/token-crypto.ts";

let failed = false;
function check(label, condition, detail) {
  if (condition) console.log(`  OK   ${label}`);
  else {
    failed = true;
    console.log(`  FAIL ${label} -- ${detail}`);
  }
}
function throws(fn) {
  try { fn(); return false; } catch { return true; }
}

const raw = randomBytes(32);
const b64 = raw.toString("base64");
const hex = raw.toString("hex");
const b64url = raw.toString("base64url");

// --- key parsing --------------------------------------------------------
check("parseTokenKey: base64 32-byte key accepted", parseTokenKey(b64)?.equals(raw) === true, b64);
check("parseTokenKey: hex 64-char key accepted", parseTokenKey(hex)?.equals(raw) === true, hex);
check("parseTokenKey: base64url key accepted", parseTokenKey(b64url)?.equals(raw) === true, b64url);
check("parseTokenKey: surrounding whitespace ignored", parseTokenKey(`  ${b64}\n`)?.equals(raw) === true, "trim");
check("parseTokenKey: 16-byte key rejected", parseTokenKey(randomBytes(16).toString("base64")) === null, "expected null");
check("parseTokenKey: 48-byte key rejected", parseTokenKey(randomBytes(48).toString("base64")) === null, "expected null");
check("parseTokenKey: a plain password rejected", parseTokenKey("correct horse battery staple") === null, "expected null");
check("parseTokenKey: empty rejected", parseTokenKey("") === null, "expected null");

// --- round trip -----------------------------------------------------------
const key = parseTokenKey(b64);
const token = "eyJhbGciOiJSUzI1NiIsImtpZCI6IjFDQUY4RTY2NzcyRDZEQzAyOEQ2NzI2RkQwMjYxNTgxNTcwRUZDMTkifQ.fake-access-token";
const enc = encryptToken(token, key);
check("round trip: decrypt(encrypt(x)) === x", decryptToken(enc, key) === token, enc);
check("format: v1.<iv>.<tag>.<ct>", /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(enc), enc);
check("ciphertext never contains the plaintext", !enc.includes("fake-access-token"), enc);

const enc2 = encryptToken(token, key);
check("random IV: same token encrypts differently each time", enc !== enc2, `${enc} vs ${enc2}`);
check("random IV: both still decrypt", decryptToken(enc2, key) === token, "decrypt enc2");
check("IV is 12 bytes", Buffer.from(enc.split(".")[1], "base64url").length === 12, enc.split(".")[1]);

const unicode = "tök€n-✓";
check("round trip: non-ASCII survives", decryptToken(encryptToken(unicode, key), key) === unicode, unicode);
check("round trip: empty string", decryptToken(encryptToken("", key), key) === "", "empty");

// --- tamper / wrong key ------------------------------------------------------
const otherKey = randomBytes(32);
check("wrong key: throws (GCM auth fails)", throws(() => decryptToken(enc, otherKey)), "expected throw");

const parts = enc.split(".");
const ct = Buffer.from(parts[3], "base64url");
ct[0] ^= 0x01;
const tampered = [parts[0], parts[1], parts[2], ct.toString("base64url")].join(".");
check("tampered ciphertext: throws", throws(() => decryptToken(tampered, key)), "expected throw");

const tag = Buffer.from(parts[2], "base64url");
tag[0] ^= 0x01;
check("tampered tag: throws", throws(() => decryptToken([parts[0], parts[1], tag.toString("base64url"), parts[3]].join("."), key)), "expected throw");
check("unknown version: throws", throws(() => decryptToken(enc.replace(/^v1\./, "v9."), key)), "expected throw");
check("garbage: throws", throws(() => decryptToken("not-a-token", key)), "expected throw");
check("encrypt with a 16-byte key: throws", throws(() => encryptToken("x", randomBytes(16))), "expected throw");

if (failed) {
  console.log("\nFAILED");
  process.exit(1);
}
console.log("\nAll token-crypto checks passed.");
