import { safeNext, type Intent } from "@/lib/safe-next";

/** Marks an auth return as a Google sign-in, so errors land on the login page instead of the email-link pages. */
export const OAUTH_MARK = "via";
export const OAUTH_GOOGLE = "google";

/**
 * Where Google sends people back to. It reuses /auth/confirm/<intent>, which already finishes PKCE sign-ins
 * and picks up a pending invitation or an unfinished "Create a room" form. `next` is allow-listed again on return.
 */
export function oauthRedirectTo(origin: string, intent: Intent, next?: string | null): string {
  const url = new URL(`/auth/confirm/${intent}`, origin);
  url.searchParams.set(OAUTH_MARK, OAUTH_GOOGLE);
  const safe = next ? safeNext(next, "") : "";
  if (safe) url.searchParams.set("next", safe);
  return url.toString();
}

/**
 * Google refuses sign-in inside embedded browsers (Messenger, Instagram, TikTok…) with "disallowed_useragent",
 * so the button explains how to open the page in a real browser instead.
 */
export function isInAppBrowser(ua: string): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|MicroMessenger|TikTok|musical_ly|Snapchat|; wv\)/i.test(ua);
}
