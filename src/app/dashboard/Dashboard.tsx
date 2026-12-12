"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Notice } from "@/components/AuthShell";
import { Dialog } from "@/components/Dialog";
import { RequireUser } from "@/components/RequireUser";
import { SiteHeader } from "@/components/SiteHeader";
import { Avatar } from "@/components/Avatar";
import { Film, Person, Plus } from "@/components/Shapes";
import Aurora from "@/components/reactbits/Aurora";
import BlurText from "@/components/reactbits/BlurText";
import CountUp from "@/components/reactbits/CountUp";
import SpotlightCard from "@/components/reactbits/SpotlightCard";
import { friendlyError } from "@/lib/errors";
import { stripsDb } from "@/lib/strips-db";
import { getBrowserSupabase } from "@/lib/supabase/client";

type RoomRow = { room_id: string; title: string; mode: string; seat: "host" | "guest"; member_count: number; max_members: number; member_names: (string | null)[] | null; expires_at: string };

function whoText(r: RoomRow) {
  const others = (r.member_names ?? []).filter(Boolean) as string[];
  if (r.member_count <= 1) return r.max_members > 2 ? "Waiting for your group" : "Waiting for your partner";
  const names = others.length ? others.slice(0, 3).join(", ") + (others.length > 3 ? ` +${others.length - 3}` : "") : "";
  return `${r.member_count} of ${r.max_members} here${names ? ` · with ${names}` : ""}`;
}

export function Dashboard() {
  const params = useSearchParams();
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-4xl px-4 pb-16 pt-4 sm:px-6">
        {params.get("verified") === "1" && <Notice tone="success">Email verified. Welcome to Klikilig!</Notice>}
        {params.get("notice") === "signed-in" && <Notice>You’re already signed in — welcome back.</Notice>}
        {params.get("notice") === "password-updated" && <Notice tone="success">Your password was updated.</Notice>}
        <RequireUser next="/dashboard">{(user) => <DashboardBody userId={user.id} />}</RequireUser>
      </main>
    </>
  );
}

const TONES = ["from-[#ffb3c1] to-[#ff7a95]", "from-[#ffd6a5] to-[#ff9f68]", "from-[#cdb4ff] to-[#9b7bff]", "from-[#a8e6cf] to-[#56c596]", "from-[#a0d8ff] to-[#5aa9e6]"];

function timeLeft(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return { text: "Ending soon", pct: 0 };
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return { text: h ? `${h}h ${m}m left` : `${m}m left`, pct: Math.min(100, (ms / 86400000) * 100) };
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Magandang umaga" : h < 18 ? "Magandang hapon" : "Magandang gabi";
}

function DashboardBody({ userId }: { userId: string }) {
  const [me, setMe] = useState<{ name: string; avatar: string } | null>(null);
  useEffect(() => {
    getBrowserSupabase().from("profiles").select("display_name, avatar").eq("id", userId).maybeSingle()
      .then(({ data }) => setMe({ name: data?.display_name ?? "", avatar: data?.avatar ?? "" }));
  }, [userId]);
  const router = useRouter();
  const [rooms, setRooms] = useState<RoomRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stripCount, setStripCount] = useState<number | null>(null);
  const [recent, setRecent] = useState<{ id: string; title: string; url: string; createdAt: number }[]>([]);
  const [confirm, setConfirm] = useState<{ room: RoomRow; action: "end" | "leave" } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await getBrowserSupabase().rpc("my_rooms");
    if (error) setError("We couldn’t load your rooms. Pull to refresh or try again.");
    else setRooms(data as RoomRow[]);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
    let urls: string[] = [];
    stripsDb.list().then((s) => {
      setStripCount(s.length);
      const top = s.slice(0, 6).map((x) => ({ id: x.id, title: x.title, createdAt: x.createdAt, url: URL.createObjectURL(x.strip) }));
      urls = top.map((x) => x.url);
      setRecent(top);
    }).catch(() => setStripCount(0));
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [load]);

  const act = async () => {
    if (!confirm) return;
    setBusy(true);
    const fn = confirm.action === "end" ? "end_room" : "leave_room";
    const { error } = await getBrowserSupabase().rpc(fn, { p_room: confirm.room.room_id });
    setBusy(false);
    if (error) { setError(friendlyError(error)); return; }
    setConfirm(null);
    void load();
  };

  return (
    <>
      <section className="relative overflow-hidden rounded-[32px] border border-rose/70 bg-gradient-to-br from-blush via-[#fff1ec] to-[#ffe6d9] p-6 shadow-[0_20px_50px_-30px_rgba(67,24,32,.5)] sm:p-8">
        <div className="pointer-events-none absolute inset-0 opacity-60" aria-hidden>
          <Aurora colorStops={["#ff9fb2", "#ffd3b5", "#b31936"]} amplitude={0.8} blend={0.6} speed={0.6} lightMode mouseInteraction={false} />
        </div>
        <div className="relative z-10 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Link href="/profile" className="shrink-0 rounded-full border-4 border-ivory shadow-md" aria-label="Edit profile"><Avatar name={me?.name} color={me?.avatar} size={64} /></Link>
            <div>
              <p className="font-[family-name:var(--font-hand)] text-2xl text-cherry">{greeting()},</p>
              <h1 className="text-4xl leading-none text-burgundy sm:text-5xl">{me && <BlurText key={me.name} text={me.name || "ka-kilig"} animateBy="letters" delay={40} trigger="load" className="flex" />}</h1>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:w-80">
            <Link href="/create" className="group rounded-2xl bg-cherry p-4 text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-cherry-dark">
              <Plus className="h-7 w-7" />
              <span className="mt-1 block font-semibold">New room</span>
              <span className="text-xs text-white/80">For 2 to 5 people</span>
            </Link>
            <Link href="/strips" className="rounded-2xl border border-rose bg-ivory p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-burgundy">
              <Film className="h-7 w-7 text-cherry" />
              <span className="mt-1 block font-semibold">My Strips</span>
              <span className="text-xs text-ink-soft">{stripCount === null ? "…" : <CountUp to={stripCount} duration={1} />} saved here</span>
            </Link>
          </div>
        </div>
      </section>
      {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}

      <section aria-labelledby="active-title" className="mt-10">
        <div className="flex items-end justify-between gap-3">
          <h2 id="active-title" className="text-3xl text-burgundy">Active rooms</h2>
          {rooms && rooms.length > 0 && <span className="text-sm text-ink-soft"><CountUp to={rooms.length} duration={1} /> open · rooms last 24 hours</span>}
        </div>
        {rooms === null ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2" role="status" aria-label="Loading rooms">
            {[0, 1].map((i) => <div key={i} className="card h-44 animate-pulse bg-blush/40" />)}
          </div>
        ) : rooms.length === 0 ? (
          <div className="card mt-4 flex flex-col items-center px-6 py-12 text-center">
            <div className="flex -space-x-3" aria-hidden>
              {[0, 1, 2].map((i) => <span key={i} className={`grid h-14 w-14 place-items-end justify-center overflow-hidden rounded-full border-4 border-ivory bg-gradient-to-br ${TONES[i]} text-white/85`}><Person className="h-11 w-11" /></span>)}
            </div>
            <h3 className="mt-5 text-2xl text-burgundy">No booths open yet</h3>
            <p className="mt-1 max-w-sm text-ink-soft">Start a room, send one link, and take a photo strip together — even if you’re miles apart.</p>
            <Link href="/create" className="btn btn-primary mt-6">Create your first room</Link>
          </div>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2">
            {rooms.map((r) => {
              const t = timeLeft(r.expires_at);
              const names = (r.member_names ?? []).filter(Boolean) as string[];
              const open = Math.max(0, r.max_members - r.member_count);
              return (
                <li key={r.room_id} className="transition hover:-translate-y-0.5">
                  <SpotlightCard theme="light" spotlightColor="rgba(179, 25, 54, 0.35)" className="flex h-full flex-col rounded-[22px] p-5"
                    style={{ ["--spotlight-card-surface" as string]: "#fffcf7", ["--spotlight-card-border" as string]: "rgba(218,182,175,.8)" }}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-serif text-2xl text-burgundy">{r.title}</p>
                      <p className="mt-0.5 text-sm text-ink-soft">{r.seat === "host" ? "You’re the host" : "You’re a guest"}{r.mode === "adult" && " · Private"}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-blush px-3 py-1 text-xs font-semibold text-cherry">{r.member_count}/{r.max_members}</span>
                  </div>
                  <div className="mt-4 flex items-center gap-3">
                    <div className="flex -space-x-2">
                      {Array.from({ length: r.member_count }, (_, i) => (
                        <span key={i} className={`grid h-9 w-9 place-items-center rounded-full border-2 border-ivory bg-gradient-to-br ${TONES[i % TONES.length]} text-sm font-semibold text-white`}>
                          {i === 0 ? "Me" : (names[i - 1] ?? "?").slice(0, 1).toUpperCase()}
                        </span>
                      ))}
                      {Array.from({ length: open }, (_, i) => <span key={`o${i}`} className="grid h-9 w-9 place-items-center rounded-full border-2 border-dashed border-rose bg-ivory text-ink-soft"><Plus className="h-3.5 w-3.5" /></span>)}
                    </div>
                    <p className="min-w-0 truncate text-sm text-ink-soft">{whoText(r)}</p>
                  </div>
                  <div className="mt-4">
                    <div className="h-1.5 overflow-hidden rounded-full bg-blush"><div className="h-full rounded-full bg-cherry" style={{ width: `${t.pct}%` }} /></div>
                    <p className="mt-1 text-xs text-ink-soft">{t.text}</p>
                  </div>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button className="btn btn-primary !min-h-11 flex-1" onClick={() => router.push(`/room/${r.room_id}`)}>Enter booth</button>
                    {r.seat === "host" && open > 0 && <button className="btn btn-secondary !min-h-11" onClick={() => router.push(`/room/${r.room_id}?invite=1`)}>Invite</button>}
                    {r.seat === "host"
                      ? <button className="btn btn-ghost !min-h-11 rounded-full text-sm" onClick={() => setConfirm({ room: r, action: "end" })}>End</button>
                      : <button className="btn btn-ghost !min-h-11 rounded-full text-sm" onClick={() => setConfirm({ room: r, action: "leave" })}>Leave</button>}
                  </div>
                  </SpotlightCard>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {recent.length > 0 && (
        <section aria-labelledby="recent-title" className="mt-12">
          <div className="flex items-end justify-between gap-3">
            <h2 id="recent-title" className="text-3xl text-burgundy">Recent strips</h2>
            <Link href="/strips" className="text-sm font-semibold text-cherry underline-offset-4 hover:underline">See all {stripCount ?? ""}</Link>
          </div>
          <ul className="no-scrollbar -mx-4 mt-4 flex snap-x gap-4 overflow-x-auto px-4 pb-3">
            {recent.map((x, i) => (
              <li key={x.id} className="shrink-0 snap-start">
                <Link href="/strips" className="group block w-36 sm:w-40">
                  <span className={`block overflow-hidden rounded-2xl border border-rose/70 bg-white p-1.5 shadow-[0_12px_30px_-18px_rgba(67,24,32,.6)] transition duration-300 group-hover:-translate-y-1 group-hover:rotate-0 ${i % 2 ? "rotate-2" : "-rotate-2"}`}>
                    { }
                    <img src={x.url} alt="" className="h-48 w-full rounded-xl object-cover object-top sm:h-56" />
                  </span>
                  <span className="mt-2 block truncate text-sm font-semibold text-burgundy">{x.title || "Photo strip"}</span>
                  <span className="block text-xs text-ink-soft">{new Date(x.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="new-title" className="mt-12">
        <h2 id="new-title" className="text-3xl text-burgundy">New in the booth</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-3">
          {[
            { t: "60 filters", d: "Light & glass overlays rendered in 3D, K-style tones and retro cams.", href: "/create", c: "from-[#ffd6e6] to-[#ffe9d6]", img: "/overlays/bokeh.png" },
            { t: "3D accessories", d: "Cowboy hats, tiaras, koala ears, aviators and a cat that takes the selfie.", href: "/create", c: "from-[#e8ddff] to-[#ffe4ef]", img: "/accessories/tiara.png" },
            { t: "Booth settings", d: "Countdown beeps, flash, vibrate and battery saver.", href: "/profile#booth", c: "from-[#d9f2e6] to-[#fff1d6]", img: "/accessories/headphones.png" },
          ].map((x) => (
            <li key={x.t}>
              <Link href={x.href} className={`group relative flex h-full flex-col overflow-hidden rounded-[22px] border border-rose/60 bg-gradient-to-br ${x.c} p-5 transition hover:-translate-y-0.5 hover:shadow-lg`}>
                { }
                <img src={x.img} alt="" aria-hidden className={`pointer-events-none absolute -right-6 -top-6 h-28 w-28 object-contain opacity-90 transition duration-500 group-hover:rotate-6 group-hover:scale-110 ${x.img.includes("overlays") ? "mix-blend-screen" : ""}`} />
                <span className="relative text-xl font-semibold text-burgundy">{x.t}</span>
                <span className="relative mt-1 pr-10 text-sm text-ink-soft">{x.d}</span>
                <span className="relative mt-4 text-sm font-semibold text-cherry">Try it →</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.action === "end" ? "End this room?" : "Leave this room?"}>
        <p className="text-ink-soft">
          {confirm?.action === "end"
            ? "Everyone will be disconnected and the invitation stops working. Photos you haven’t downloaded or saved to My Strips will be gone."
            : "You’ll be disconnected and your seat is freed. Photos you haven’t downloaded or saved will be gone on this device."}
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row-reverse">
          <button className="btn btn-primary" onClick={act} disabled={busy}>{busy ? "Working…" : confirm?.action === "end" ? "End room" : "Leave room"}</button>
          <button className="btn btn-secondary" onClick={() => setConfirm(null)}>Keep it</button>
        </div>
      </Dialog>
    </>
  );
}
