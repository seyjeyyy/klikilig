"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "@/components/AuthShell";
import { RequireUser } from "@/components/RequireUser";
import { Avatar, AVATAR_COLORS, avatarColor, DEFAULT_AVATAR } from "@/components/Avatar";
import { ADULT_MODE_UI_ENABLED } from "@/lib/env";
import { getBrowserSupabase } from "@/lib/supabase/client";


type Msg = { tone: "success" | "error"; text: string } | null;

export function Profile() {
  return <RequireUser next="/profile">{(user) => <ProfileBody userId={user.id} email={user.email ?? ""} pendingEmail={user.new_email ?? null} />}</RequireUser>;
}

function ProfileBody({ userId, email, pendingEmail }: { userId: string; email: string; pendingEmail: string | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<string>(DEFAULT_AVATAR);
  const [loaded, setLoaded] = useState(false);
  const [profileMsg, setProfileMsg] = useState<Msg>(null);
  const [saving, setSaving] = useState(false);
  const [eligibility, setEligibility] = useState<string | null>(null);

  useEffect(() => {
    const sb = getBrowserSupabase();
    sb.from("profiles").select("display_name, avatar").eq("id", userId).maybeSingle().then(({ data }) => {
      setName(data?.display_name ?? "");
      setAvatar(AVATAR_COLORS.some((c) => c.id === data?.avatar) ? data!.avatar : DEFAULT_AVATAR);
      setLoaded(true);
    });
    if (ADULT_MODE_UI_ENABLED) sb.from("age_eligibility").select("expires_at").maybeSingle().then(({ data }) => setEligibility(data?.expires_at ?? null));
  }, [userId]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true); setProfileMsg(null);
    const { error } = await getBrowserSupabase().from("profiles")
      .update({ display_name: name.trim().slice(0, 40), avatar, updated_at: new Date().toISOString() }).eq("id", userId);
    setSaving(false);
    setProfileMsg(error ? { tone: "error", text: "Couldn’t save your profile. Try again." } : { tone: "success", text: "Profile saved." });
  };

  // ---- email
  const [newEmail, setNewEmail] = useState("");
  const [emailMsg, setEmailMsg] = useState<Msg>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const changeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = newEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) { setEmailMsg({ tone: "error", text: "Enter a valid email address." }); return; }
    if (next.toLowerCase() === email.toLowerCase()) { setEmailMsg({ tone: "error", text: "That’s already your email." }); return; }
    setEmailBusy(true); setEmailMsg(null);
    const { error } = await getBrowserSupabase().auth.updateUser({ email: next }, { emailRedirectTo: `${window.location.origin}/auth/confirm/dashboard` });
    setEmailBusy(false);
    if (error) {
      const rate = /rate|too many/i.test(error.message) || error.code === "over_email_send_rate_limit";
      setEmailMsg({ tone: "error", text: rate ? "Too many emails were sent. Wait a few minutes and try again." : /registered|exists/i.test(error.message) ? "That email is already used by another account." : "We couldn’t change your email. Try again." });
      return;
    }
    setNewEmail("");
    setEmailMsg({ tone: "success", text: `Check ${next} (and possibly your current email) for a confirmation link. Your email changes after you confirm.` });
  };

  // ---- password
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [pwMsg, setPwMsg] = useState<Msg>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) { setPwMsg({ tone: "error", text: "Use at least 8 characters." }); return; }
    if (pw !== pw2) { setPwMsg({ tone: "error", text: "The two passwords don’t match." }); return; }
    setPwBusy(true); setPwMsg(null);
    const { error } = await getBrowserSupabase().auth.updateUser({ password: pw });
    setPwBusy(false);
    if (error) {
      const reauth = /reauth|recent/i.test(error.message);
      setPwMsg({ tone: "error", text: /same/i.test(error.message) ? "Choose a password different from your current one." : reauth ? "For your security, log out and log back in, then try again." : /weak|short|characters/i.test(error.message) ? "That password is too weak. Try a longer one." : "We couldn’t change your password. Try again." });
      return;
    }
    setPw(""); setPw2("");
    setPwMsg({ tone: "success", text: "Password changed." });
  };

  // ---- sessions
  const [outBusy, setOutBusy] = useState<"local" | "global" | null>(null);
  const logout = async (scope: "local" | "global") => {
    if (scope === "global" && !confirm("Log out on every device where you’re signed in?")) return;
    setOutBusy(scope);
    await getBrowserSupabase().auth.signOut({ scope }).catch(() => undefined);
    router.replace("/");
  };

  return (
    <div className="space-y-5">
      <section className="card p-6 sm:p-8" aria-labelledby="profile-title">
        <div className="flex items-center gap-4">
          <Avatar name={name || email} color={avatar} size={64} className="shadow-md" />
          <div className="min-w-0">
            <h1 id="profile-title" className="truncate text-4xl">{loaded ? name || "Your profile" : "Your profile"}</h1>
            <p className="truncate text-ink-soft">{email}</p>
          </div>
        </div>
        {profileMsg && <div className="mt-4"><Notice tone={profileMsg.tone}>{profileMsg.text}</Notice></div>}
        <form onSubmit={saveProfile} className="mt-6 space-y-5">
          <div>
            <label htmlFor="dn" className="label">Display name</label>
            <input id="dn" className="field" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="What should others call you?" />
            <p className="hint mt-1">People in your booths see this name.</p>
          </div>
          <fieldset>
            <legend className="label">Avatar color</legend>
            <div className="flex flex-wrap gap-3">
              {AVATAR_COLORS.map((c) => (
                <label key={c.id} title={c.label} className={`relative grid h-12 w-12 cursor-pointer place-items-center rounded-full bg-gradient-to-br ${avatarColor(c.id)} transition has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-cherry ${avatar === c.id ? "ring-4 ring-cherry ring-offset-2 ring-offset-ivory" : "hover:scale-105"}`}>
                  <input type="radio" name="avatar" value={c.id} checked={avatar === c.id} onChange={() => setAvatar(c.id)} className="sr-only" />
                  <span className="sr-only">{c.label}</span>
                  {avatar === c.id && <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12l5 5 9-10" /></svg>}
                </label>
              ))}
            </div>
            <p className="hint mt-2">Your initials show on this color in booths and the menu.</p>
          </fieldset>
          <button className="btn btn-primary" disabled={saving || !loaded} aria-busy={saving}>{saving ? "Saving…" : "Save profile"}</button>
        </form>
      </section>

      <section className="card p-6 sm:p-8" aria-labelledby="email-title">
        <h2 id="email-title" className="text-2xl">Email</h2>
        <p className="mt-1 text-ink-soft">Current: <strong>{email}</strong>{pendingEmail && <> · waiting to confirm <strong>{pendingEmail}</strong></>}</p>
        {emailMsg && <div className="mt-3"><Notice tone={emailMsg.tone}>{emailMsg.text}</Notice></div>}
        <form onSubmit={changeEmail} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="ne" className="sr-only">New email</label>
          <input id="ne" type="email" autoComplete="email" className="field flex-1" placeholder="New email address" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          <button className="btn btn-secondary" disabled={emailBusy || !newEmail.trim()} aria-busy={emailBusy}>{emailBusy ? "Sending…" : "Change email"}</button>
        </form>
      </section>

      <section className="card p-6 sm:p-8" aria-labelledby="pw-title">
        <h2 id="pw-title" className="text-2xl">Password</h2>
        {pwMsg && <div className="mt-3"><Notice tone={pwMsg.tone}>{pwMsg.text}</Notice></div>}
        <form onSubmit={changePassword} className="mt-4 grid gap-3">
          <div>
            <label htmlFor="pw1" className="label">New password</label>
            <input id="pw1" type="password" autoComplete="new-password" className="field" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} />
          </div>
          <div>
            <label htmlFor="pw2" className="label">Repeat new password</label>
            <input id="pw2" type="password" autoComplete="new-password" className="field" minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} />
          </div>
          <button className="btn btn-secondary justify-self-start" disabled={pwBusy || !pw} aria-busy={pwBusy}>{pwBusy ? "Changing…" : "Change password"}</button>
        </form>
      </section>

      {ADULT_MODE_UI_ENABLED && (
        <section className="card p-6 sm:p-8">
          <h2 className="text-2xl">Adult private sessions</h2>
          <p className="mt-1 text-ink-soft">
            {eligibility && new Date(eligibility) > new Date()
              ? `Age verification complete (valid until ${new Date(eligibility).toLocaleDateString()}).`
              : "Requires age verification through our verification provider. We store only the result and its expiry — never your ID."}
          </p>
        </section>
      )}

      <section className="card p-6 sm:p-8" aria-labelledby="session-title">
        <h2 id="session-title" className="text-2xl">Sign out</h2>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button className="btn btn-primary" onClick={() => void logout("local")} disabled={!!outBusy}>{outBusy === "local" ? "Logging out…" : "Log out"}</button>
          <button className="btn btn-secondary" onClick={() => void logout("global")} disabled={!!outBusy}>{outBusy === "global" ? "Logging out…" : "Log out on all devices"}</button>
        </div>
        <p className="hint mt-3">Photos saved in <Link href="/strips" className="underline">My Strips</Link> stay on this device after you log out.</p>
      </section>
    </div>
  );
}
