/**
 * Short-lived, opaque continuation kept in an HttpOnly cookie so a pending
 * invitation (or an unfinished "Create a room" form) survives login/signup
 * without putting any invitation secret into an auth return URL.
 */
export const CONTINUATION_COOKIE = "kl_continue";
export const CONTINUATION_MAX_AGE = 60 * 60; // 1 hour

export type CreateDraft = { title: string; layout: string; mode: "standard" | "adult"; idempotencyKey: string; maxMembers?: number };
export type Continuation =
  | { kind: "invite"; token: string; exp: number }
  | { kind: "create"; draft: CreateDraft; exp: number };

const TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/;
const LAYOUTS = new Set(["strip3", "strip4", "strip2", "polaroid", "square", "grid6", "trio"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isInviteToken(t: unknown): t is string {
  return typeof t === "string" && TOKEN_RE.test(t);
}

export function encodeContinuation(c: Continuation): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

export function decodeContinuation(raw: string | undefined, now = Date.now()): Continuation | null {
  if (!raw || raw.length > 2048) return null;
  try {
    const v = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (typeof v?.exp !== "number" || v.exp < now) return null;
    if (v.kind === "invite" && isInviteToken(v.token)) return { kind: "invite", token: v.token, exp: v.exp };
    if (v.kind === "create" && v.draft && typeof v.draft === "object") {
      const d = v.draft;
      if (typeof d.title !== "string" || d.title.length > 60) return null;
      if (!LAYOUTS.has(d.layout)) return null;
      if (d.mode !== "standard" && d.mode !== "adult") return null;
      if (typeof d.idempotencyKey !== "string" || !UUID_RE.test(d.idempotencyKey)) return null;
      const maxMembers = d.maxMembers === undefined ? 2 : d.maxMembers;
      if (!Number.isInteger(maxMembers) || maxMembers < 2 || maxMembers > 5) return null;
      if (d.mode === "adult" && maxMembers !== 2) return null;
      return { kind: "create", draft: { title: d.title, layout: d.layout, mode: d.mode, idempotencyKey: d.idempotencyKey, maxMembers }, exp: v.exp };
    }
  } catch {
    return null;
  }
  return null;
}

export function continuationCookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: "lax" as const, secure, path: "/", maxAge: CONTINUATION_MAX_AGE };
}
