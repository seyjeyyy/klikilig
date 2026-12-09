/** Same-site destinations the auth flow may return to. Everything else falls back. */
const ALLOWED_PREFIXES = ["/dashboard", "/invite", "/create", "/room/", "/strips", "/settings", "/profile", "/reset-password"];

export function safeNext(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw || typeof raw !== "string") return fallback;
  if (raw.length > 200) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(raw)) return fallback;
  let url: URL;
  try {
    url = new URL(raw, "https://klikilig.invalid");
  } catch {
    return fallback;
  }
  if (url.origin !== "https://klikilig.invalid") return fallback;
  const path = url.pathname;
  const ok = ALLOWED_PREFIXES.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : p + "/") || path === p.replace(/\/$/, ""));
  if (!ok) return fallback;
  if (path.startsWith("/room/") && !/^\/room\/[0-9a-f-]{36}$/.test(path)) return fallback;
  return path + url.search;
}

export type Intent = "dashboard" | "invite" | "create";
export function parseIntent(raw: string | null | undefined): Intent {
  return raw === "invite" || raw === "create" ? raw : "dashboard";
}
export function intentPath(intent: Intent): string {
  return intent === "invite" ? "/invite" : intent === "create" ? "/create" : "/dashboard";
}
