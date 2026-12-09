"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "@/components/AuthShell";
import { RequireUser } from "@/components/RequireUser";
import { SiteHeader } from "@/components/SiteHeader";
import { ADULT_MODE_UI_ENABLED } from "@/lib/env";
import { getBrowserSupabase } from "@/lib/supabase/client";

export default function SettingsPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-lg px-4 pb-16 pt-4">
        <RequireUser next="/settings">{(user) => <Settings userId={user.id} email={user.email ?? ""} />}</RequireUser>
      </main>
    </>
  );
}

function Settings({ userId, email }: { userId: string; email: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [eligibility, setEligibility] = useState<string | null>(null);
  useEffect(() => {
    const sb = getBrowserSupabase();
    sb.from("profiles").select("display_name").eq("id", userId).maybeSingle().then(({ data }) => setName(data?.display_name ?? ""));
    if (ADULT_MODE_UI_ENABLED) sb.from("age_eligibility").select("expires_at").maybeSingle().then(({ data }) => setEligibility(data?.expires_at ?? null));
  }, [userId]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await getBrowserSupabase().from("profiles").update({ display_name: name.trim().slice(0, 40), updated_at: new Date().toISOString() }).eq("id", userId);
    setMsg(error ? { tone: "error", text: "Couldn’t save. Try again." } : { tone: "success", text: "Saved." });
  };
  const logout = async () => { await getBrowserSupabase().auth.signOut(); router.replace("/"); };

  return (
    <div className="card p-6 sm:p-8">
      <h1 className="text-4xl">Settings</h1>
      <p className="mt-1 text-ink-soft">Signed in as {email}</p>
      {msg && <div className="mt-4"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      <form onSubmit={save} className="mt-6 space-y-3">
        <label htmlFor="dn" className="label">Name your partner sees</label>
        <input id="dn" className="field" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn btn-primary">Save</button>
      </form>
      {ADULT_MODE_UI_ENABLED && (
        <section className="mt-8 border-t border-rose pt-6">
          <h2 className="text-2xl">Adult private sessions</h2>
          <p className="mt-1 text-ink-soft">
            {eligibility && new Date(eligibility) > new Date()
              ? `Age verification complete (valid until ${new Date(eligibility).toLocaleDateString()}).`
              : "Requires age verification through our verification provider. We store only the result and its expiry — never your ID."}
          </p>
        </section>
      )}
      <button className="btn btn-secondary mt-8 w-full" onClick={logout}>Log out</button>
    </div>
  );
}
