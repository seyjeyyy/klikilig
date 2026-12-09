import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { CONTINUATION_COOKIE, decodeContinuation } from "@/lib/continuation";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, supabaseConfigured } from "@/lib/env";
import { intentPath, parseIntent, type Intent } from "@/lib/safe-next";

const OTP_TYPES: EmailOtpType[] = ["signup", "email", "recovery", "email_change", "invite", "magiclink"];

type CookieWrite = { name: string; value: string; options: Record<string, unknown> };

/**
 * Single handler for every email link:
 *  - token_hash + type  (primary strategy; matches the templates in supabase/templates)
 *  - code               (PKCE fallback when the default Supabase template is still in use)
 *  - error_code         (Supabase redirect errors delivered as query params)
 * Never logs the URL, token, or code.
 */
export async function handleEmailConfirmation(request: NextRequest, intentParam?: string): Promise<NextResponse> {
  const url = request.nextUrl;
  const origin = url.origin;
  const tokenHash = url.searchParams.get("token_hash");
  const rawType = url.searchParams.get("type");
  const code = url.searchParams.get("code");
  const errorCode = url.searchParams.get("error_code");
  const type = OTP_TYPES.includes(rawType as EmailOtpType) ? (rawType as EmailOtpType) : null;
  const intent: Intent = parseIntent(intentParam ?? url.searchParams.get("intent"));
  const isRecovery = intentParam === "recovery" || type === "recovery";

  if (!supabaseConfigured()) {
    return NextResponse.redirect(new URL(`/auth/status?state=unknown&intent=${isRecovery ? "recovery" : intent}`, origin), { status: 303 });
  }

  const writes: CookieWrite[] = [];
  const cacheHeaders: Record<string, string> = {};
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        list.forEach((c) => writes.push(c as CookieWrite));
        Object.assign(cacheHeaders, headers ?? {});
      },
    },
  });

  const finish = (path: string) => {
    const res = NextResponse.redirect(new URL(path, origin), { status: 303 });
    writes.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
    Object.entries(cacheHeaders).forEach(([k, v]) => res.headers.set(k, v));
    res.headers.set("Cache-Control", "private, no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  };

  const successDestination = (): string => {
    if (isRecovery) return "/reset-password";
    const cont = decodeContinuation(request.cookies.get(CONTINUATION_COOKIE)?.value);
    if (cont?.kind === "invite") return "/invite?verified=1";
    if (cont?.kind === "create") return "/create?verified=1";
    // Continuation missing (e.g. link opened in another browser): the target page explains next steps.
    return `${intentPath(intent)}?verified=1`;
  };

  const alreadySignedIn = async (): Promise<boolean> => {
    const { data } = await supabase.auth.getUser();
    return Boolean(data.user);
  };

  const statusPage = (state: string) =>
    finish(`/auth/status?state=${state}&intent=${isRecovery ? "recovery" : intent}`);

  if (errorCode) {
    if (await alreadySignedIn()) return finish(successDestination().replace("verified=1", "notice=signed-in"));
    return statusPage(errorCode === "otp_expired" ? "expired" : "invalid");
  }

  if (tokenHash && type) {
    const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      if (!data.session) return finish(`/login?verified=1&intent=${intent}`);
      return finish(successDestination());
    }
    // Used or expired link. If this browser already holds a verified session, continue with it.
    if (await alreadySignedIn()) {
      return finish(isRecovery ? "/reset-password" : successDestination().replace("verified=1", "notice=signed-in"));
    }
    const expired = error.code === "otp_expired" || /expired/i.test(error.message);
    return statusPage(expired ? "expired" : "invalid");
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return finish(successDestination());
    if (await alreadySignedIn()) return finish(successDestination().replace("verified=1", "notice=signed-in"));
    // Supabase only issues a PKCE code after verifying the email. If the verifier is missing
    // (link opened in a different browser/app), the email IS verified but this browser has no session.
    const verifierMissing = /verifier|code_verifier|flow state/i.test(error.message) || error.code === "flow_state_not_found";
    if (verifierMissing && !isRecovery) return finish(`/login?verified=1&intent=${intent}`);
    return statusPage(/expired/i.test(error.message) ? "expired" : "unknown");
  }

  if (await alreadySignedIn()) return finish(successDestination().replace("verified=1", "notice=signed-in"));
  return statusPage("unknown");
}
