"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthShell, Notice, NotConfigured } from "@/components/AuthShell";
import { GoogleButton } from "@/components/GoogleButton";
import { ResendConfirmation } from "@/components/ResendConfirmation";
import { supabaseConfigured } from "@/lib/env";
import { intentPath, parseIntent, safeNext } from "@/lib/safe-next";
import { getBrowserSupabase } from "@/lib/supabase/client";

export function LoginForm() {
  const params = useSearchParams();
  const router = useRouter();
  const intent = parseIntent(params.get("intent"));
  const next = safeNext(params.get("next"), intentPath(intent));
  const verified = params.get("verified") === "1";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) { setError("Enter your email and password."); return; }
    if (!supabaseConfigured()) { setError("Klikilig isn’t connected to its database yet."); return; }
    setBusy(true); setError(null); setUnconfirmed(false);
    const { error } = await getBrowserSupabase().auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      if (/confirm/i.test(error.message) || error.code === "email_not_confirmed") { setUnconfirmed(true); setError("Your email isn’t confirmed yet. Check your inbox, or send a new link below."); }
      else setError("That email and password don’t match. Try again or reset your password.");
      return;
    }
    router.replace(next);
    router.refresh();
  };

  return (
    <AuthShell title="Log in" subtitle={intent === "invite" ? "Log in to accept your private invitation." : intent === "create" ? "Log in to create your booth." : undefined}>
      {!supabaseConfigured() && <NotConfigured />}
      {verified && <Notice tone="success">Email verified. Log in to continue.</Notice>}
      {params.get("notice") === "password-updated" && <Notice tone="success">Password updated. Log in with your new password.</Notice>}
      {params.get("error") === "google" && !error && <Notice tone="error">Google sign-in didn’t finish. Try again, or log in with your email and password.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <GoogleButton intent={intent} next={params.get("next")} />
      <form onSubmit={submit} noValidate className="space-y-4">
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" type="email" className="field" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <input id="password" type="password" className="field" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button className="btn btn-primary w-full" disabled={busy} aria-busy={busy}>{busy ? "Logging in…" : "Log in"}</button>
      </form>
      {unconfirmed && <div className="mt-6"><ResendConfirmation intent={intent} initialEmail={email} /></div>}
      <div className="mt-6 flex flex-col gap-2 text-sm text-ink-soft">
        <Link className="font-semibold text-cherry underline underline-offset-4" href="/forgot-password">Forgot your password?</Link>
        <p>New here? <Link className="font-semibold text-cherry underline underline-offset-4" href={`/signup?intent=${intent}`}>Sign up</Link></p>
      </div>
    </AuthShell>
  );
}
