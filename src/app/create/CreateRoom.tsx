"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Notice, NotConfigured } from "@/components/AuthShell";
import { SiteHeader } from "@/components/SiteHeader";
import { useUser } from "@/components/useUser";
import type { CreateDraft } from "@/lib/continuation";
import { ADULT_MODE_UI_ENABLED, supabaseConfigured } from "@/lib/env";
import { friendlyError } from "@/lib/errors";
import { rememberInviteToken } from "@/lib/invite-store";
import { LAYOUTS } from "@/lib/booth/compose";
import { getBrowserSupabase } from "@/lib/supabase/client";

const SIZES = [
  { n: 2, label: "Just us two", hint: "Couple booth" },
  { n: 3, label: "Up to 3", hint: "Small group" },
  { n: 4, label: "Up to 4", hint: "Barkada" },
  { n: 5, label: "Up to 5", hint: "Whole squad" },
];

export function CreateRoom() {
  const { loading, user } = useUser();
  const params = useSearchParams();
  const router = useRouter();
  const [title, setTitle] = useState("Our photo date");
  const [layout, setLayout] = useState("strip3");
  const [mode, setMode] = useState<"standard" | "adult">("standard");
  const [size, setSize] = useState(2);
  const [adultEligible, setAdultEligible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resumed, setResumed] = useState(false);
  const keyRef = useRef<string>("");

  useEffect(() => {
    keyRef.current ||= crypto.randomUUID();
    // Resume a draft saved before signup/login (once).
    fetch("/api/continuation", { cache: "no-store" }).then((r) => r.json()).then((c: { kind: string | null; draft?: CreateDraft }) => {
      if (c.kind === "create" && c.draft) {
        setTitle(c.draft.title); setLayout(c.draft.layout); setMode(c.draft.mode); setSize(c.draft.maxMembers ?? 2);
        keyRef.current = c.draft.idempotencyKey;
        setResumed(true);
      }
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!user || !ADULT_MODE_UI_ENABLED) return;
    getBrowserSupabase().from("age_eligibility").select("expires_at").maybeSingle().then(({ data }) => {
      setAdultEligible(Boolean(data && new Date(data.expires_at) > new Date()));
    });
  }, [user]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const draft: CreateDraft = { title: title.trim().slice(0, 60) || "Our photo date", layout, mode, idempotencyKey: keyRef.current, maxMembers: mode === "adult" ? 2 : size };
    if (!user) {
      setBusy(true);
      await fetch("/api/continuation", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "create", draft }) }).catch(() => undefined);
      router.push("/signup?intent=create");
      return;
    }
    setBusy(true);
    const { data, error } = await getBrowserSupabase().rpc("create_room", {
      p_title: draft.title, p_layout: draft.layout, p_mode: draft.mode, p_idempotency_key: draft.idempotencyKey, p_max_members: draft.maxMembers ?? 2,
    });
    if (error) { setBusy(false); setError(friendlyError(error, "We couldn’t create your room. Check your connection and try again.")); return; }
    const row = (data as { room_id: string; invite_token: string | null }[])[0];
    if (row.invite_token) rememberInviteToken(row.room_id, row.invite_token);
    await fetch("/api/continuation", { method: "DELETE" }).catch(() => undefined);
    router.replace(`/room/${row.room_id}?invite=1`);
  };

  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-lg px-4 pb-16 pt-4">
        {params.get("verified") === "1" && <Notice tone="success">Email verified. Welcome to Klikilig!{resumed ? " Let’s finish your room." : ""}</Notice>}
        {params.get("notice") === "signed-in" && <Notice>You’re signed in. Let’s finish your room.</Notice>}
        {!supabaseConfigured() && <NotConfigured />}
        <div className="card p-6 sm:p-8">
          <h1 className="text-4xl">Create a room</h1>
          <p className="mt-2 text-ink-soft">No camera needed yet — you can send the invitation first.</p>
          {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
          <form onSubmit={submit} className="mt-6 space-y-6">
            <div>
              <label htmlFor="title" className="label">Room title <span className="font-normal text-ink-soft">(optional)</span></label>
              <input id="title" className="field" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
              <p className="hint mt-1">Only people in the booth see this.</p>
            </div>
            <fieldset>
              <legend className="label">How many people?</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {SIZES.map((s) => (
                  <label key={s.n} className={`cursor-pointer rounded-2xl border-2 p-3 ${size === s.n && mode !== "adult" ? "border-cherry bg-blush" : "border-rose bg-white"} ${mode === "adult" && s.n !== 2 ? "opacity-50" : ""}`}>
                    <input type="radio" name="size" value={s.n} checked={size === s.n} disabled={mode === "adult" && s.n !== 2} onChange={() => setSize(s.n)} className="sr-only" />
                    <span className="block font-semibold">{s.label}</span>
                    <span className="text-sm text-ink-soft">{s.hint}</span>
                  </label>
                ))}
              </div>
              <p className="hint mt-1">Everyone joins with one link. You can change this later in the booth.</p>
            </fieldset>
            <fieldset>
              <legend className="label">Starting layout</legend>
              <div className="grid grid-cols-2 gap-2">
                {LAYOUTS.map((l) => (
                  <label key={l.id} className={`cursor-pointer rounded-2xl border-2 p-3 ${layout === l.id ? "border-cherry bg-blush" : "border-rose bg-white"}`}>
                    <input type="radio" name="layout" value={l.id} checked={layout === l.id} onChange={() => setLayout(l.id)} className="sr-only" />
                    <span className="block font-semibold">{l.label}</span>
                    <span className="text-sm text-ink-soft">{l.hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="label">Session type</legend>
              <div className="grid gap-2">
                <label className={`cursor-pointer rounded-2xl border-2 p-3 ${mode === "standard" ? "border-cherry bg-blush" : "border-rose bg-white"}`}>
                  <input type="radio" name="mode" checked={mode === "standard"} onChange={() => setMode("standard")} className="sr-only" />
                  <span className="block font-semibold">Standard</span>
                  <span className="text-sm text-ink-soft">Photos, filters, postcard. You can save strips on your device.</span>
                </label>
                {ADULT_MODE_UI_ENABLED && user && adultEligible && (
                  <label className={`cursor-pointer rounded-2xl border-2 p-3 ${mode === "adult" ? "border-cherry bg-blush" : "border-rose bg-white"}`}>
                    <input type="radio" name="mode" checked={mode === "adult"} onChange={() => { setMode("adult"); setSize(2); }} className="sr-only" />
                    <span className="block font-semibold">Adult private (18+)</span>
                    <span className="text-sm text-ink-soft">For two verified adults. Separate consent for camera, each shot and each download. Nothing is saved on the device.</span>
                  </label>
                )}
              </div>
            </fieldset>
            <button className="btn btn-primary w-full text-lg" disabled={busy || loading || !supabaseConfigured()} aria-busy={busy}>
              {busy ? "Creating…" : user || loading ? "Create room" : "Create room (sign up first)"}
            </button>
            {!loading && !user && <p className="hint text-center">We’ll keep these choices while you sign up or log in.</p>}
          </form>
        </div>
      </main>
    </>
  );
}
