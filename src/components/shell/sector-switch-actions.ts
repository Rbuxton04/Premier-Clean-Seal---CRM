"use server";

import { cookies } from "next/headers";
import { SECTOR_COOKIE_NAME, type SectorCookieValue } from "@/lib/sector";

/** Sets the top-bar sector switch's cookie. The switch calls router.refresh() right after this, so every server component downstream re-reads it on the same round trip. */
export async function setSectorFilterAction(value: SectorCookieValue): Promise<void> {
  const store = await cookies();
  store.set(SECTOR_COOKIE_NAME, value, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
}
