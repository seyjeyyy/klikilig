"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";

export type Room = {
  id: string; host_id: string; title: string; mode: "standard" | "adult"; status: "active" | "ended";
  layout: "strip2" | "strip3" | "strip4" | "polaroid" | "square" | "grid6" | "trio"; countdown_seconds: number; target_shots: number; max_members: number;
  match_filters: boolean; shared_filter_id: string; shared_strength: number; effects: unknown; revision: number;
  created_at: string; expires_at: string; ended_at: string | null;
};
export type Member = { user_id: string; seat: "host" | "guest"; position: number; ready: boolean; filter_id: string; strength: number };
export type Round = {
  id: string; shot_index: number; attempt: number; scheduled_at: string; status: "scheduled" | "completed" | "failed" | "cancelled";
  frozen: { match_filters: boolean; shared_filter_id: string; shared_strength: number; effects: unknown; seed: number;
    positions?: number[]; members: Record<string, { filter_id: string; strength: number }> };
};
export type Consent = { user_id: string; purpose: string; scope: string; withdrawn_at: string | null };

export type Snapshot = { room: Room; members: Member[]; names: Record<string, string>; avatars: Record<string, string>; rounds: Round[]; consents: Consent[] };
export type SnapshotState = { status: "loading" } | { status: "missing" } | { status: "error" } | { status: "ready"; snap: Snapshot };

/** Authoritative room state from Postgres. Refetched after every notification and on reconnect. */
export function useRoomSnapshot(roomId: string, enabled: boolean) {
  const [state, setState] = useState<SnapshotState>({ status: "loading" });
  const inflight = useRef<Promise<void> | null>(null);
  const again = useRef(false);

  const fetchOnce = useCallback(async () => {
    const sb = getBrowserSupabase();
    const [roomRes, memRes, roundRes, consentRes] = await Promise.all([
      sb.from("rooms").select("*").eq("id", roomId).maybeSingle(),
      sb.from("room_members").select("user_id, seat, position, ready, filter_id, strength").eq("room_id", roomId).order("position"),
      sb.from("capture_rounds").select("id, shot_index, attempt, scheduled_at, status, frozen").eq("room_id", roomId).order("created_at", { ascending: true }).limit(200),
      sb.from("consents").select("user_id, purpose, scope, withdrawn_at").eq("room_id", roomId).is("withdrawn_at", null),
    ]);
    if (roomRes.error || memRes.error) { setState((s) => (s.status === "ready" ? s : { status: "error" })); return; }
    if (!roomRes.data) { setState({ status: "missing" }); return; }
    const members = (memRes.data ?? []) as Member[];
    const names: Record<string, string> = {};
    const avatars: Record<string, string> = {};
    if (members.length) {
      const { data } = await sb.from("profiles").select("id, display_name, avatar").in("id", members.map((m) => m.user_id));
      (data ?? []).forEach((p: { id: string; display_name: string; avatar: string }) => { names[p.id] = p.display_name; avatars[p.id] = p.avatar; });
    }
    setState({
      status: "ready",
      snap: { room: roomRes.data as Room, members, names, avatars, rounds: (roundRes.data ?? []) as Round[], consents: (consentRes.data ?? []) as Consent[] },
    });
  }, [roomId]);

  const refresh = useCallback(async () => {
    if (inflight.current) { again.current = true; return inflight.current; }
    inflight.current = (async () => {
      do { again.current = false; await fetchOnce().catch(() => undefined); } while (again.current);
    })().finally(() => { inflight.current = null; });
    return inflight.current;
  }, [fetchOnce]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    // Safety net for missed notifications while the page is visible.
    const id = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 6000);
    const onVis = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("online", onVis); };
  }, [enabled, refresh]);

  return { state, refresh };
}
