export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export function supabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
}

const isLocalUrl = (u: string) => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(u);

/**
 * Public site URL for metadata (og:image) and invitation links.
 * A localhost value is ignored once deployed, so link previews never point at a dev machine.
 */
export function siteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") ?? "";
  if (typeof window !== "undefined") {
    const here = window.location.origin;
    return configured && !(isLocalUrl(configured) && !isLocalUrl(here)) ? configured : here;
  }
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (configured && !(vercel && isLocalUrl(configured))) return configured;
  if (vercel) return `https://${vercel}`;
  return configured || "http://localhost:3000";
}

/** UI hint only. The database (app_config + age_eligibility) is the real authority. */
export const ADULT_MODE_UI_ENABLED = process.env.NEXT_PUBLIC_ADULT_PRIVATE_ENABLED === "true";

export const PRODUCT = {
  name: "Klikilig",
  tagline: "Magkalayo man, isang klik lang.",
  inviteMessage: "Tara, Klikilig tayo? I made us a private photo booth.",
  defaultCaption: "Closer, even from here.",
} as const;
