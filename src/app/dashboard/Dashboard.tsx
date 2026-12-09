"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Notice } from "@/components/AuthShell";
import { Dialog } from "@/components/Dialog";
import { RequireUser } from "@/components/RequireUser";
import { SiteHeader } from "@/components/SiteHeader";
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
        <RequireUser next="/dashboard">{() => <DashboardBody />}</RequireUser>
      </main>
    </>
  );
}

function DashboardBody() {
  const router = useRouter();
  const [rooms, setRooms] = useState<RoomRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stripCount, setStripCount] = useState<number | null>(null);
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
    stripsDb.list().then((s) => setStripCount(s.length)).catch(() => setStripCount(0));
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-4xl text-burgundy">Your booth</h1>
          <p className="text-ink-soft">Create a room for 2 to 5 people, then send one link to everyone.</p>
        </div>
        <Link href="/create" className="btn btn-primary">Create a room</Link>
      </div>
      {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}

      <section aria-labelledby="active-title" className="mt-8">
        <h2 id="active-title" className="text-2xl">Active rooms</h2>
        {rooms === null ? <p role="status" className="mt-3 text-ink-soft">Loading rooms…</p>
          : rooms.length === 0 ? <p className="card mt-3 p-5 text-ink-soft">No active rooms. Rooms last 24 hours after you create them.</p>
          : (
            <ul className="mt-3 grid gap-3">
              {rooms.map((r) => (
                <li key={r.room_id} className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-serif text-xl">{r.title}</p>
                    <p className="text-sm text-ink-soft">
                      {r.seat === "host" ? "You’re the host" : "You’re a guest"} · {whoText(r)} ·{" "}
                      Expires {new Date(r.expires_at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}
                      {r.mode === "adult" && " · Private session"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className="btn btn-primary !min-h-11" onClick={() => router.push(`/room/${r.room_id}`)}>Resume</button>
                    {r.seat === "host" && r.member_count < r.max_members && <button className="btn btn-secondary !min-h-11" onClick={() => router.push(`/room/${r.room_id}?invite=1`)}>{r.max_members > 2 ? "Invite people" : "Invite partner"}</button>}
                    {r.seat === "host"
                      ? <button className="btn btn-ghost rounded-full" onClick={() => setConfirm({ room: r, action: "end" })}>End room</button>
                      : <button className="btn btn-ghost rounded-full" onClick={() => setConfirm({ room: r, action: "leave" })}>Leave</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
      </section>

      <section aria-labelledby="strips-title" className="mt-10">
        <h2 id="strips-title" className="text-2xl">My Strips</h2>
        <Link href="/strips" className="card mt-3 flex items-center justify-between p-5 hover:border-cherry">
          <span><span className="font-semibold">{stripCount ?? "…"} saved</span> <span className="text-ink-soft">· Saved on this device</span></span>
          <span aria-hidden>→</span>
        </Link>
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
