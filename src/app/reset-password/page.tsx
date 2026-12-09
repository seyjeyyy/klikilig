"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell, Notice } from "@/components/AuthShell";
import { useUser } from "@/components/useUser";
import { getBrowserSupabase } from "@/lib/supabase/client";

export default function ResetPassword() {
  const { loading, user } = useUser();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setError("Use at least 8 characters."); return; }
    if (password !== confirm) { setError("The two passwords don’t match."); return; }
    setBusy(true); setError(null);
    const { error } = await getBrowserSupabase().auth.updateUser({ password });
    setBusy(false);
    if (error) { setError(/same/i.test(error.message) ? "Choose a password different from your old one." : "We couldn’t update your password. Request a new reset link."); return; }
    router.replace("/dashboard?notice=password-updated");
  };

  if (loading) return <AuthShell title="Choose a new password"><p className="text-ink-soft" role="status">Checking your reset link…</p></AuthShell>;
  if (!user) {
    return (
      <AuthShell title="Reset link expired">
        <Notice tone="error">This reset link is no longer valid, or it was opened in a different browser.</Notice>
        <Link href="/forgot-password" className="btn btn-primary w-full">Send a new reset link</Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password">
      {error && <Notice tone="error">{error}</Notice>}
      <form onSubmit={submit} noValidate className="space-y-4">
        <div>
          <label htmlFor="pw" className="label">New password</label>
          <input id="pw" type="password" autoComplete="new-password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <label htmlFor="pw2" className="label">Type it again</label>
          <input id="pw2" type="password" autoComplete="new-password" className="field" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <button className="btn btn-primary w-full" disabled={busy} aria-busy={busy}>{busy ? "Saving…" : "Save new password"}</button>
      </form>
    </AuthShell>
  );
}
