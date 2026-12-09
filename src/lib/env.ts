export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export function supabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
}

/** Trusted origin for invitation links. Falls back to the current origin only in the browser. */
export function siteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  if (typeof window !== "undefined") return window.location.origin;
  return "http://localhost:3000";
}

/** UI hint only. The database (app_config + age_eligibility) is the real authority. */
export const ADULT_MODE_UI_ENABLED = process.env.NEXT_PUBLIC_ADULT_PRIVATE_ENABLED === "true";

export const PRODUCT = {
  name: "Klikilig",
  tagline: "Magkalayo man, isang klik lang.",
  inviteMessage: "Tara, Klikilig tayo? I made us a private photo booth.",
  defaultCaption: "Closer, even from here.",
} as const;
