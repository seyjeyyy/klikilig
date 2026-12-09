"use client";
import { useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import type { Intent } from "@/lib/safe-next";

export function ResendConfirmation({ intent, initialEmail = "" }: { intent: Intent; initialEmail?: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const resend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) { setMsg({ tone: "err", text: "Enter the email address you signed up with." }); return; }
    setBusy(true); setMsg(null);
    const { error } = await getBrowserSupabase().auth.resend({
      type: "signup", email, options: { emailRedirectTo: `${window.location.origin}/auth/confirm/${intent}` },
    });
    setBusy(false);
    if (error) {
      setMsg({ tone: "err", text: /rate|seconds/i.test(error.message) ? "Please wait a minute before asking for another email." : "We couldn’t send that email. Check the address, or log in if you’ve already confirmed." });
    } else {
      setMsg({ tone: "ok", text: `If ${email} needs confirming, a fresh link is on its way. Open it on this device.` });
      setCooldown(60);
    }
  };

  return (
    <form onSubmit={resend} noValidate className="space-y-3">
      <div>
        <label htmlFor="resend-email" className="label">Email</label>
        <input id="resend-email" type="email" autoComplete="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)}
          aria-describedby={msg ? "resend-msg" : undefined} />
      </div>
      <button className="btn btn-secondary w-full" disabled={busy || cooldown > 0} aria-busy={busy}>
        {busy ? "Sending…" : cooldown > 0 ? `Send again in ${cooldown}s` : "Send a new confirmation email"}
      </button>
      {msg && <p id="resend-msg" role={msg.tone === "err" ? "alert" : "status"} className={msg.tone === "err" ? "error-text" : "text-sm text-emerald-800"}>{msg.text}</p>}
    </form>
  );
}
