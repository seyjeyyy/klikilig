"use client";
import { useEffect } from "react";

/**
 * Supabase reports some email-link outcomes in the URL fragment (#error_code=otp_expired …),
 * which the server never sees. Without this, a user tapping an expired link lands on the
 * public page with no explanation. Fragment values are never logged.
 */
export function AuthFragmentHandler() {
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash || hash.length < 2 || window.location.pathname === "/invite") return;
    const p = new URLSearchParams(hash.slice(1));
    const code = p.get("error_code");
    if (code || p.get("error")) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
      window.location.replace(`/auth/status?state=${code === "otp_expired" ? "expired" : "invalid"}`);
    } else if (p.get("access_token") && p.get("type")) {
      // Implicit-flow link from an old template: send the user somewhere that can explain.
      history.replaceState(null, "", window.location.pathname + window.location.search);
      window.location.replace(p.get("type") === "recovery" ? "/forgot-password?state=relink" : "/login?verified=1");
    }
  }, []);
  return null;
}
