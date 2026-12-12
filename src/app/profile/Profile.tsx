"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "@/components/AuthShell";
import { RequireUser } from "@/components/RequireUser";
import { Avatar, AVATAR_COLORS, avatarColor, DEFAULT_AVATAR } from "@/components/Avatar";
import { ADULT_MODE_UI_ENABLED } from "@/lib/env";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { DEFAULT_PREFS, getPrefs, onPrefs, playSound, resetPrefs, setPrefs, type Prefs } from "@/lib/prefs";
import { stripsDb } from "@/lib/strips-db";

const NAV = [
  { id: "profile", label: "Profile", d: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0" },
  { id: "booth", label: "Booth", d: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" },
  { id: "account", label: "Sign-in", d: "M6 10V8a6 6 0 1 1 12 0v2M5 10h14v11H5zM12 14v3" },
  { id: "device", label: "This device", d: "M7 3h10v18H7zM11 18h2" },
  { id: "session", label: "Sign out", d: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" },
] as const;

function Icon({ d, className = "h-5 w-5" }: { d: string; className?: string }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}

function SectionHead({ id, title, desc }: { id: string; title: string; desc?: string }) {
  const nav = NAV.find((n) => n.id === id);
  return (
    <div className="flex items-start gap-3">
      {nav && <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-blush text-cherry"><Icon d={nav.d} /></span>}
      <div>
        <h2 id={`${id}-title`} className="text-2xl leading-tight">{title}</h2>
        {desc && <p className="text-sm text-ink-soft">{desc}</p>}
      </div>
    </div>
  );
}

function Toggle({ label, desc, checked, onChange }: { label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-rose/60 bg-white/70 p-4 transition hover:border-rose">
      <span>
        <span className="block font-semibold text-burgundy">{label}</span>
        <span className="block text-sm text-ink-soft">{desc}</span>
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="relative h-7 w-12 shrink-0 rounded-full bg-rose/70 transition peer-checked:bg-cherry peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-cherry after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
    </label>
  );
}


type Msg = { tone: "success" | "error"; text: string } | null;

export function Profile() {
  return <RequireUser next="/profile">{(user) => <ProfileBody userId={user.id} email={user.email ?? ""} pendingEmail={user.new_email ?? null}
    providers={((user.app_metadata?.providers as string[] | undefined) ?? [user.app_metadata?.provider as string ?? "email"]).filter(Boolean)} createdAt={user.created_at} />}</RequireUser>;
}

function ProfileBody({ userId, email, pendingEmail, providers, createdAt }: { userId: string; email: string; pendingEmail: string | null; providers: string[]; createdAt: string }) {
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

  // ---- device preferences
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  useEffect(() => { setPrefsState(getPrefs()); return onPrefs(() => setPrefsState(getPrefs())); }, []); // eslint-disable-line react-hooks/set-state-in-effect -- localStorage
  const pref = <K extends keyof Prefs>(k: K, v: Prefs[K]) => { setPrefsState(setPrefs({ [k]: v } as Partial<Prefs>)); if (k === "sounds" && v) playSound("go"); };

  // ---- this device
  const [stripCount, setStripCount] = useState<number | null>(null);
  const [deviceMsg, setDeviceMsg] = useState<Msg>(null);
  useEffect(() => { stripsDb.list().then((l) => setStripCount(l.length)).catch(() => setStripCount(0)); }, []);
  const clearStrips = async () => {
    if (!confirm(`Delete all ${stripCount ?? ""} saved strips from this device? This can’t be undone.`)) return;
    const all = await stripsDb.list().catch(() => []);
    await Promise.all(all.map((x) => stripsDb.remove(x.id)));
    setStripCount(0);
    setDeviceMsg({ tone: "success", text: "Saved strips deleted from this device." });
  };
  const resetAll = () => {
    resetPrefs();
    for (const k of ["kl_accessory", "klikilig:fav-filters"]) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
    setDeviceMsg({ tone: "success", text: "Preferences, favorite filters and face accessories were reset." });
  };

  const [active, setActive] = useState("profile");
  useEffect(() => {
    const els = NAV.map((n) => document.getElementById(n.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (vis) setActive(vis.target.id);
    }, { rootMargin: "-20% 0px -60% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const since = new Date(createdAt);
  const hasGoogle = providers.includes("google");
  const hasEmail = providers.includes("email");

  return (
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-[28px] border border-rose/60 bg-gradient-to-br from-blush via-ivory to-[#ffe9d6] p-6 shadow-[0_20px_50px_-30px_rgba(67,24,32,.5)] sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-cherry/10 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-[#ffb36b]/20 blur-3xl" />
        <div className="relative flex flex-wrap items-center gap-5">
          <Avatar name={name || email} color={avatar} size={84} className="shadow-lg ring-4 ring-white" />
          <div className="min-w-0 flex-1">
            <p className="font-hand text-2xl text-cherry">Settings</p>
            <h1 id="settings-title" className="truncate text-4xl sm:text-5xl">{loaded ? name || "Your profile" : "Your profile"}</h1>
            <p className="truncate text-ink-soft">{email}</p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            {hasGoogle && <span className="rounded-full bg-white px-3 py-1.5 text-burgundy shadow-sm">Google</span>}
            {hasEmail && <span className="rounded-full bg-white px-3 py-1.5 text-burgundy shadow-sm">Email</span>}
            {!Number.isNaN(since.getTime()) && <span className="rounded-full bg-white/70 px-3 py-1.5 text-ink-soft">Since {since.toLocaleDateString(undefined, { month: "short", year: "numeric" })}</span>}
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
        <nav aria-label="Settings sections" className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 lg:sticky lg:top-6 lg:mx-0 lg:flex-col lg:self-start lg:overflow-visible lg:px-0">
          {NAV.map((n) => (
            <a key={n.id} href={`#${n.id}`} aria-current={active === n.id ? "true" : undefined}
              className={`flex shrink-0 items-center gap-2.5 rounded-full px-4 py-2.5 text-sm font-semibold transition lg:rounded-2xl ${active === n.id ? "bg-burgundy text-cream shadow" : "text-ink hover:bg-white"}`}>
              <Icon d={n.d} className="h-4 w-4" />{n.label}
            </a>
          ))}
        </nav>

        <div className="space-y-6">
          <section id="profile" className="card scroll-mt-6 p-6 sm:p-8" aria-labelledby="profile-title">
            <SectionHead id="profile" title="Profile" desc="How you show up in booths." />
            {profileMsg && <div className="mt-4"><Notice tone={profileMsg.tone}>{profileMsg.text}</Notice></div>}
            <form onSubmit={saveProfile} className="mt-6 space-y-5">
              <div>
                <label htmlFor="dn" className="label">Display name</label>
                <input id="dn" className="field" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="What should others call you?" />
                <p className="hint mt-1">People in your booths see this name. {name.length}/40</p>
              </div>
              <fieldset>
                <legend className="label">Avatar color</legend>
                <div className="flex flex-wrap gap-3">
                  {AVATAR_COLORS.map((c) => (
                    <label key={c.id} title={c.label} className={`relative grid h-12 w-12 cursor-pointer place-items-center rounded-full bg-gradient-to-br ${avatarColor(c.id)} transition has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-cherry ${avatar === c.id ? "ring-4 ring-cherry ring-offset-2 ring-offset-ivory" : "hover:scale-110"}`}>
                      <input type="radio" name="avatar" value={c.id} checked={avatar === c.id} onChange={() => setAvatar(c.id)} className="sr-only" />
                      <span className="sr-only">{c.label}</span>
                      {avatar === c.id && <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12l5 5 9-10" /></svg>}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex items-center gap-3 rounded-2xl bg-white/70 p-3">
                <Avatar name={name || email} color={avatar} size={40} />
                <span className="text-sm text-ink-soft">Preview: this is how others see you in the booth.</span>
              </div>
              <button className="btn btn-primary" disabled={saving || !loaded} aria-busy={saving}>{saving ? "Saving…" : "Save profile"}</button>
            </form>
          </section>

          <section id="booth" className="card scroll-mt-6 p-6 sm:p-8" aria-labelledby="booth-title">
            <SectionHead id="booth" title="Booth preferences" desc="Saved on this device only." />
            <div className="mt-5 grid gap-3">
              <Toggle label="Countdown sounds" desc="Soft beeps before each photo and a shutter click." checked={prefs.sounds} onChange={(v) => pref("sounds", v)} />
              <Toggle label="Screen flash" desc="A quick white flash when the photo is taken." checked={prefs.flash} onChange={(v) => pref("flash", v)} />
              <Toggle label="Vibrate on capture" desc="A short buzz on phones that support it." checked={prefs.haptics} onChange={(v) => pref("haptics", v)} />
              <Toggle label="Pose guide" desc="Show the shared-heart pose guide when two of you are in a booth." checked={prefs.poseGuide} onChange={(v) => pref("poseGuide", v)} />
              <Toggle label="Reduce motion" desc="Turn off animations across Klikilig." checked={prefs.reduceMotion} onChange={(v) => pref("reduceMotion", v)} />
              <fieldset className="rounded-2xl border border-rose/60 bg-white/70 p-4">
                <legend className="sr-only">Live preview quality</legend>
                <p className="font-semibold text-burgundy">Live preview quality</p>
                <p className="text-sm text-ink-soft">Your photos are always saved at full quality.</p>
                <div className="mt-3 grid grid-cols-2 gap-2 rounded-full bg-cream p-1">
                  {([["high", "Sharp"], ["saver", "Battery saver"]] as const).map(([v, l]) => (
                    <label key={v} className={`cursor-pointer rounded-full px-3 py-2 text-center text-sm font-semibold transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cherry ${prefs.previewQuality === v ? "bg-burgundy text-cream shadow" : "text-ink hover:bg-white"}`}>
                      <input type="radio" name="pq" className="sr-only" checked={prefs.previewQuality === v} onChange={() => pref("previewQuality", v)} />{l}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </section>

          <section id="account" className="card scroll-mt-6 p-6 sm:p-8" aria-labelledby="account-title">
            <SectionHead id="account" title="Sign-in" desc="Email, password and connected accounts." />
            <ul className="mt-5 grid gap-2 sm:grid-cols-2">
              <li className="flex items-center gap-3 rounded-2xl border border-rose/60 bg-white/70 p-3">
                <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.2-4.7 3.2-8z" /><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1-3.7 1-2.8 0-5.2-1.9-6.1-4.5H2.2v2.8A11 11 0 0 0 12 23z" /><path fill="#FBBC05" d="M5.9 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.2a11 11 0 0 0 0 9.8z" /><path fill="#EA4335" d="M12 5.4c1.6 0 3 .6 4.1 1.6l3.1-3.1A11 11 0 0 0 2.2 7.1l3.7 2.8C6.8 7.3 9.2 5.4 12 5.4z" /></svg>
                <span className="flex-1 text-sm font-semibold">Google</span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${hasGoogle ? "bg-[#e3f5ea] text-[#1f6b3a]" : "bg-cream text-ink-soft"}`}>{hasGoogle ? "Connected" : "Not used"}</span>
              </li>
              <li className="flex items-center gap-3 rounded-2xl border border-rose/60 bg-white/70 p-3">
                <Icon d="M4 6h16v12H4zM4 7l8 6 8-6" className="h-6 w-6 text-cherry" />
                <span className="flex-1 text-sm font-semibold">Email &amp; password</span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${hasEmail ? "bg-[#e3f5ea] text-[#1f6b3a]" : "bg-cream text-ink-soft"}`}>{hasEmail ? "Connected" : "Not set"}</span>
              </li>
            </ul>

            <h3 className="mt-7 text-xl">Email</h3>
            <p className="mt-1 text-ink-soft">Current: <strong>{email}</strong>{pendingEmail && <> · waiting to confirm <strong>{pendingEmail}</strong></>}</p>
            {emailMsg && <div className="mt-3"><Notice tone={emailMsg.tone}>{emailMsg.text}</Notice></div>}
            <form onSubmit={changeEmail} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <label htmlFor="ne" className="sr-only">New email</label>
              <input id="ne" type="email" autoComplete="email" className="field flex-1" placeholder="New email address" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
              <button className="btn btn-secondary" disabled={emailBusy || !newEmail.trim()} aria-busy={emailBusy}>{emailBusy ? "Sending…" : "Change email"}</button>
            </form>

            <h3 className="mt-7 text-xl">{hasEmail ? "Password" : "Add a password"}</h3>
            {!hasEmail && <p className="mt-1 text-sm text-ink-soft">You sign in with Google. Add a password to also sign in with your email.</p>}
            {pwMsg && <div className="mt-3"><Notice tone={pwMsg.tone}>{pwMsg.text}</Notice></div>}
            <form onSubmit={changePassword} className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="pw1" className="label">New password</label>
                <input id="pw1" type="password" autoComplete="new-password" className="field" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} />
              </div>
              <div>
                <label htmlFor="pw2" className="label">Repeat new password</label>
                <input id="pw2" type="password" autoComplete="new-password" className="field" minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <div className="mb-3 flex gap-1" aria-hidden>{[8, 12, 16].map((n) => <span key={n} className={`h-1.5 flex-1 rounded-full ${pw.length >= n ? "bg-cherry" : "bg-rose/50"}`} />)}</div>
                <button className="btn btn-secondary" disabled={pwBusy || !pw} aria-busy={pwBusy}>{pwBusy ? "Saving…" : hasEmail ? "Change password" : "Add password"}</button>
              </div>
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

          <section id="device" className="card scroll-mt-6 p-6 sm:p-8" aria-labelledby="device-title">
            <SectionHead id="device" title="This device" desc="Things Klikilig keeps only on this browser." />
            {deviceMsg && <div className="mt-4"><Notice tone={deviceMsg.tone}>{deviceMsg.text}</Notice></div>}
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-rose/60 bg-white/70 p-4">
                <p className="text-3xl font-bold text-burgundy tabular-nums">{stripCount ?? "–"}</p>
                <p className="text-sm text-ink-soft">saved strips</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href="/strips" className="btn btn-secondary !min-h-10 !px-4 text-sm">Open My Strips</Link>
                  <button type="button" onClick={() => void clearStrips()} disabled={!stripCount} className="btn btn-ghost !min-h-10 text-sm text-cherry">Delete all</button>
                </div>
              </div>
              <div className="rounded-2xl border border-rose/60 bg-white/70 p-4">
                <p className="font-semibold text-burgundy">Reset preferences</p>
                <p className="text-sm text-ink-soft">Booth settings, favorite filters and your face accessories go back to default.</p>
                <button type="button" onClick={resetAll} className="btn btn-secondary mt-3 !min-h-10 !px-4 text-sm">Reset</button>
              </div>
            </div>
          </section>

          <section id="session" className="card scroll-mt-6 p-6 sm:p-8" aria-labelledby="session-title">
            <SectionHead id="session" title="Sign out" />
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              <button className="btn btn-primary" onClick={() => void logout("local")} disabled={!!outBusy}>{outBusy === "local" ? "Logging out…" : "Log out"}</button>
              <button className="btn btn-secondary" onClick={() => void logout("global")} disabled={!!outBusy}>{outBusy === "global" ? "Logging out…" : "Log out on all devices"}</button>
            </div>
            <p className="hint mt-3">Photos saved in <Link href="/strips" className="underline">My Strips</Link> stay on this device after you log out.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
