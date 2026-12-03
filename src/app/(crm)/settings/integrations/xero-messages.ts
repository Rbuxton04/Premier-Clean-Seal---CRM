// Phase 2B, section 1 -- the ?xero= codes the OAuth routes redirect back
// with, turned into plain-English banners. Codes only -- never a token or
// a Xero error body in a URL.
export const xeroCallbackMessages: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Xero connected." },
  choose: { ok: true, text: "Xero authorised more than one organisation -- pick the one to use below." },
  cancelled: { ok: false, text: "Connecting to Xero was cancelled." },
  "state-mismatch": { ok: false, text: "That Xero sign-in link had expired or didn't match -- start again with Connect Xero." },
  "auth-error": { ok: false, text: "Xero didn't complete the connection -- try again, and check the redirect URI on the Xero app matches exactly." },
  "no-organisation": { ok: false, text: "No Xero organisation was authorised -- tick your organisation on Xero's consent screen." },
  "not-configured": { ok: false, text: "Xero isn't set up yet -- add the XERO_* settings in Render first (steps below)." },
  "admin-only": { ok: false, text: "Only an Admin can connect Xero." },
};
