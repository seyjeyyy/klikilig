"use client";
import { useEffect, useState } from "react";
import { supabaseConfigured } from "@/lib/env";
import { isInAppBrowser, oauthRedirectTo } from "@/lib/oauth";
import type { Intent } from "@/lib/safe-next";
import { getBrowserSupabase } from "@/lib/supabase/client";

/** "Continue with Google". Sign-in finishes on /auth/confirm/<intent>, like the email links. */
export function GoogleButton({ intent, next, label = "Continue with Google", hint, quietInApp = false }: {
  intent: Intent; next?: string | null; label?: string; hint?: string;
  /** The page already explains in-app browsers: render nothing there. */
  quietInApp?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inApp, setInApp] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the browser-only user agent
    setInApp(isInAppBrowser(navigator.userAgent));
  }, []);

  const start = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    const { error } = await getBrowserSupabase().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: oauthRedirectTo(window.location.origin, intent, next), queryParams: { prompt: "select_account" } },
    });
    // On success the browser is already on its way to Google.
    if (error) { setBusy(false); setError("We couldn’t open Google sign-in. Try again, or use your email and password."); }
  };

  if (inApp) {
    if (quietInApp) return null;
    return (
      <>
      <div className="rounded-2xl border border-rose bg-white p-4 text-sm">
        <p className="font-semibold">Google sign-in doesn’t work inside Messenger or Instagram.</p>
        <p className="mt-1 text-ink-soft">Tap ⋯ and choose <strong>Open in browser</strong> (Chrome or Safari), or use your email below.</p>
        <button type="button" className="btn btn-secondary mt-3 w-full"
          onClick={() => navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true)).catch(() => undefined)}>
          {copied ? "Link copied" : "Copy this page’s link"}
        </button>
      </div>
      <OrDivider />
      </>
    );
  }

  return (
    <div>
      <button type="button" onClick={start} disabled={busy || !supabaseConfigured()} aria-busy={busy}
        className="btn w-full border-[1.5px] border-[#747775] bg-white text-[#1f1f1f] hover:bg-[#f8f8f8]">
        <GoogleMark className="h-5 w-5" />
        {busy ? "Opening Google…" : label}
      </button>
      {error && <p role="alert" className="error-text mt-2">{error}</p>}
      {hint && <p className="hint mt-2 text-center">{hint}</p>}
      <OrDivider />
    </div>
  );
}

/** "or" divider between Google and the email form. */
function OrDivider() {
  return (
    <div className="my-5 flex items-center gap-3 text-sm text-ink-soft" aria-hidden>
      <span className="h-px flex-1 bg-rose" />or use your email<span className="h-px flex-1 bg-rose" />
    </div>
  );
}

function GoogleMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
