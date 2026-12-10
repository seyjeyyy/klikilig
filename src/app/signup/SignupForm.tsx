"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthShell, Notice, NotConfigured } from "@/components/AuthShell";
import { GoogleButton } from "@/components/GoogleButton";
import { ResendConfirmation } from "@/components/ResendConfirmation";
import { supabaseConfigured } from "@/lib/env";
import { intentPath, parseIntent } from "@/lib/safe-next";
import { getBrowserSupabase } from "@/lib/supabase/client";

export function SignupForm() {
  const params = useSearchParams();
  const router = useRouter();
  const intent = parseIntent(params.get("intent"));
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = "Tell us what to call you.";
    if (!/^\S+@\S+\.\S+$/.test(email)) errs.email = "Enter a valid email address.";
    if (password.length < 8) errs.password = "Use at least 8 characters.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (!supabaseConfigured()) { setFormError("Klikilig isn’t connected to its database yet, so accounts can’t be created."); return; }
    setBusy(true); setFormError(null);
    const { data, error } = await getBrowserSupabase().auth.signUp({
      email, password,
      options: { data: { display_name: name.trim().slice(0, 40) }, emailRedirectTo: `${window.location.origin}/auth/confirm/${intent}` },
    });
    setBusy(false);
    if (error) {
      const msg = error.message ?? "";
      const code = (error as { code?: string }).code ?? "";
      setFormError(
        /registered|exists/i.test(msg) ? "That email already has an account. Log in instead."
        : /password/i.test(msg) ? msg
        : code === "over_email_send_rate_limit" || /rate limit/i.test(msg) ? "Too many confirmation emails were sent just now. Wait a bit, then try again."
        : /not authorized|sending|smtp|timeout|deadline/i.test(msg) || error.status === 504 ? "We couldn’t send your confirmation email right now. Please try again in a few minutes."
        : "We couldn’t create your account. Please try again.");
      return;
    }
    if (data.session) { router.replace(intentPath(intent)); return; } // confirmation disabled in this project
    setSentTo(email);
  };

  if (sentTo) {
    return (
      <AuthShell title="Check your email" subtitle={<>We sent a confirmation link to <strong>{sentTo}</strong>.</>}>
        <ol className="mb-6 list-decimal space-y-1 pl-5 text-ink-soft">
          <li>Open the email from Klikilig.</li>
          <li>Tap <strong>Confirm email address</strong>.</li>
          <li>{intent === "invite" ? "You’ll come back to your invitation." : intent === "create" ? "You’ll come back to finish creating your room." : "You’ll land on your dashboard."}</li>
        </ol>
        <p className="hint mb-4">Tip: open the link on this device and browser so we can bring you back to where you were.</p>
        <ResendConfirmation intent={intent} initialEmail={sentTo} />
        <p className="mt-6 text-sm"><button className="font-semibold text-cherry underline underline-offset-4" onClick={() => setSentTo(null)}>Use a different email</button></p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Create your account" subtitle={intent === "invite" ? "Sign up to accept your private invitation." : intent === "create" ? "Sign up to create your booth." : "It only takes a minute."}>
      {!supabaseConfigured() && <NotConfigured />}
      {formError && <Notice tone="error">{formError}</Notice>}
      <GoogleButton intent={intent} label="Sign up with Google" hint="No password or confirmation email needed." />
      <form onSubmit={submit} noValidate className="space-y-4">
        <div>
          <label htmlFor="name" className="label">What should your partner call you?</label>
          <input id="name" className="field" autoComplete="nickname" maxLength={40} value={name} onChange={(e) => setName(e.target.value)}
            aria-invalid={!!errors.name} aria-describedby={errors.name ? "name-err" : undefined} />
          {errors.name && <p id="name-err" className="error-text mt-1">{errors.name}</p>}
        </div>
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" type="email" className="field" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!errors.email} aria-describedby={errors.email ? "email-err" : undefined} />
          {errors.email && <p id="email-err" className="error-text mt-1">{errors.email}</p>}
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <input id="password" type="password" className="field" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!errors.password} aria-describedby="password-hint" />
          <p id="password-hint" className={errors.password ? "error-text mt-1" : "hint mt-1"}>{errors.password ?? "At least 8 characters."}</p>
        </div>
        <button className="btn btn-primary w-full" disabled={busy} aria-busy={busy}>{busy ? "Creating account…" : "Sign up"}</button>
      </form>
      <p className="mt-6 text-sm text-ink-soft">Already have an account? <Link className="font-semibold text-cherry underline underline-offset-4" href={`/login?intent=${intent}`}>Log in</Link></p>
    </AuthShell>
  );
}
