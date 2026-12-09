"use client";
import Link from "next/link";
import { useState } from "react";
import { AuthShell, Notice, NotConfigured } from "@/components/AuthShell";
import { supabaseConfigured } from "@/lib/env";
import { getBrowserSupabase } from "@/lib/supabase/client";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) { setError("Enter a valid email address."); return; }
    setBusy(true); setError(null);
    const { error } = await getBrowserSupabase().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/confirm/recovery` });
    setBusy(false);
    if (error && /rate|seconds/i.test(error.message)) { setError("Please wait a minute before trying again."); return; }
    setSent(true); // Same message whether or not the account exists.
  };
  return (
    <AuthShell title="Reset your password" subtitle="We’ll email you a link to choose a new one.">
      {!supabaseConfigured() && <NotConfigured />}
      {sent ? (
        <Notice tone="success">If an account exists for {email}, a reset link is on its way. Open it on this device.</Notice>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          {error && <Notice tone="error">{error}</Notice>}
          <div>
            <label htmlFor="email" className="label">Email</label>
            <input id="email" type="email" autoComplete="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <button className="btn btn-primary w-full" disabled={busy || !supabaseConfigured()} aria-busy={busy}>{busy ? "Sending…" : "Send reset link"}</button>
        </form>
      )}
      <p className="mt-6 text-sm"><Link href="/login" className="font-semibold text-cherry underline underline-offset-4">Back to log in</Link></p>
    </AuthShell>
  );
}
