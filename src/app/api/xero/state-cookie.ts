// Phase 2B, section 1 -- the OAuth "state" cookie shared by the connect and
// callback routes: random, httpOnly, scoped to /api/xero, gone after 10
// minutes, and deleted as soon as the callback has checked it.
export const XERO_STATE_COOKIE = "pcs_xero_state";
export const XERO_STATE_MAX_AGE_SECONDS = 600;

export function stateCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/api/xero",
    maxAge,
  };
}
