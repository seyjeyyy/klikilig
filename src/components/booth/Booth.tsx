"use client";
import type { RealtimeChannel } from "@supabase/supabase-js";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Notice } from "@/components/AuthShell";
import { Dialog } from "@/components/Dialog";
import { StampMark } from "@/components/Logo";
import { PostcardFlip3D } from "@/components/PostcardFlip3D";
import { RequireUser } from "@/components/RequireUser";
import {
  buildPair, canvasToBlob, captureHalf, defaultEditor, ensureFonts, renderBack, renderFront, renderPostcardSpread,
  type EditorState, type Layout,
} from "@/lib/booth/compose";
import { normalizeEffects, startLiveEffects, type EffectsState } from "@/lib/booth/effects";
import { PeerSession, type Seat, type SignalMsg } from "@/lib/booth/peer";
import type { Received } from "@/lib/booth/transfer";
import { friendlyError } from "@/lib/errors";
import { getFilter } from "@/lib/filters";
import { clampGraphemes, countGraphemes, NOTE_LIMIT } from "@/lib/graphemes";
import { downloadBlob, stripsDb } from "@/lib/strips-db";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { CameraTile } from "./CameraTile";
import { InviteSheet } from "./InviteSheet";
import { StripEditor } from "./StripEditor";
import { EffectsPanel, FilterTray } from "./Trays";
import { CAMERA_ERROR_TEXT, useCamera } from "./useCamera";
import { useRoomSnapshot, type Round } from "./useRoomSnapshot";

const PROMPTS = ["Look toward the middle", "Make your partner laugh", "Half-heart — line it up!", "Your best ‘miss you’ face", "Both point at each other", "Pretend you’re sharing a secret"];
type NoteStatus = "writing" | "sealed" | "skipped" | "none";
type FinalState = { rev: number; withPostcard: boolean; strip?: Uint8Array; postcard?: Uint8Array; partnerHas: boolean; error?: string };

export function Booth({ roomId }: { roomId: string }) {
  return <RequireUser next={`/room/${roomId}`}>{(user) => <BoothInner roomId={roomId} userId={user.id} />}</RequireUser>;
}

function useReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- media query is browser-only
    setR(m.matches);
    const on = () => setR(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return r;
}

function hashSeed(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
function rpc(fn: string, args: Record<string, unknown>) { return getBrowserSupabase().rpc(fn, args); }

function BoothInner({ roomId, userId }: { roomId: string; userId: string }) {
  const search = useSearchParams();
  const router = useRouter();
  const { state, refresh } = useRoomSnapshot(roomId, true);
  const snap = state.status === "ready" ? state.snap : null;
  const room = snap?.room ?? null;
  const me = snap?.members.find((m) => m.user_id === userId) ?? null;
  const partner = snap?.members.find((m) => m.user_id !== userId) ?? null;
  const mySeat: Seat | null = me?.seat ?? null;
  const partnerSeat: Seat | null = mySeat === "host" ? "guest" : mySeat === "guest" ? "host" : null;
  const isHost = mySeat === "host";
  const isAdult = room?.mode === "adult";
  const camera = useCamera();
  const reduced = useReducedMotion();

  const [error, setError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(search.get("invite") === "1");
  const [menuOpen, setMenuOpen] = useState(false);
  const [tab, setTab] = useState<"filters" | "effects">("filters");

  // ---------------------------------------------------------------- realtime + peer
  const peerRef = useRef<PeerSession | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [conn, setConn] = useState<{ ice: string; channelOpen: boolean }>({ ice: "new", channelOpen: false });
  const [rt, setRt] = useState<"connecting" | "live" | "error">("connecting");
  const [partnerOnline, setPartnerOnline] = useState(false);
  const [partnerCam, setPartnerCam] = useState<{ on: boolean; facing: string }>({ on: false, facing: "user" });
  const handlers = useRef<{ onMessage: (m: Record<string, unknown>) => void; onFile: (r: Received) => void; onChannelOpen: () => void }>({ onMessage: () => {}, onFile: () => {}, onChannelOpen: () => {} });

  const poke = useCallback(() => { void channelRef.current?.send({ type: "broadcast", event: "poke", payload: {} }); }, []);

  useEffect(() => {
    if (!mySeat) return;
    let cancelled = false;
    const sb = getBrowserSupabase();
    const peer = new PeerSession(mySeat, [{ urls: ["stun:stun.l.google.com:19302"] }], {
      onRemoteStream: (s) => setRemoteStream(s ? new MediaStream(s.getTracks()) : null),
      onState: (s) => setConn((prev) => {
        if (s.channelOpen && !prev.channelOpen) setTimeout(() => handlers.current.onChannelOpen(), 0);
        return s;
      }),
      onMessage: (m) => handlers.current.onMessage(m),
      onFile: (r) => handlers.current.onFile(r),
      sendSignal: (msg: SignalMsg) => { void channelRef.current?.send({ type: "broadcast", event: "sig", payload: msg }); },
    }, search.get("relay") === "1");
    peerRef.current = peer;
    (async () => {
      const ice = await fetch("/api/turn", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (ice?.iceServers) peer.setIceServers(ice.iceServers);
      await sb.realtime.setAuth();
      if (cancelled) return;
      const ch = sb.channel(`room:${roomId}`, { config: { private: true, broadcast: { self: false }, presence: { key: peer.sessionId } } });
      channelRef.current = ch;
      ch.on("broadcast", { event: "sig" }, ({ payload }) => { void peer.handleSignal(payload as SignalMsg).catch(() => undefined); })
        .on("broadcast", { event: "poke" }, () => { void refresh(); })
        .on("presence", { event: "sync" }, () => {
          const st = ch.presenceState<{ user_id: string }>();
          setPartnerOnline(Object.values(st).flat().some((p) => p.user_id !== userId));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "room_members", filter: `room_id=eq.${roomId}` }, () => { void refresh(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "capture_rounds", filter: `room_id=eq.${roomId}` }, () => { void refresh(); })
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${roomId}` }, () => { void refresh(); })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            setRt("live");
            void ch.track({ user_id: userId });
            peer.hello();
            void refresh(); // authoritative snapshot after (re)joining
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setRt("error");
          else if (status === "CLOSED") setRt("connecting");
        });
    })();
    const onVisible = () => { if (document.visibilityState === "visible") peer.hello(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      peer.close();
      peerRef.current = null;
      if (channelRef.current) void sb.removeChannel(channelRef.current);
      channelRef.current = null;
      setRemoteStream(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mySeat, roomId, userId]);

  // Re-announce when the partner (re)appears.
  useEffect(() => { if (partnerOnline) peerRef.current?.hello(); }, [partnerOnline, partner?.user_id]);

  // ---------------------------------------------------------------- clock offset
  const offsetRef = useRef(0);
  useEffect(() => {
    const t0 = Date.now();
    void rpc("server_now", {}).then(({ data }) => {
      const t1 = Date.now();
      if (typeof data === "string") offsetRef.current = Date.parse(data) - (t0 + t1) / 2;
    });
  }, []);

  // ---------------------------------------------------------------- adult consent
  const consents = useMemo(() => snap?.consents ?? [], [snap?.consents]);
  const consentCount = useCallback((purpose: string, scope: string) => new Set(consents.filter((c) => c.purpose === purpose && c.scope === scope).map((c) => c.user_id)).size, [consents]);
  const hasMine = useCallback((purpose: string, scope: string) => consents.some((c) => c.purpose === purpose && c.scope === scope && c.user_id === userId), [consents, userId]);
  const [stoppedSharing, setStoppedSharing] = useState(false);
  const liveBoth = !isAdult || consentCount("live_media", "") >= 2;
  const publishAllowed = !isAdult || (liveBoth && !stoppedSharing);

  useEffect(() => { peerRef.current?.setLocalTracks(camera.video, camera.audio); }, [camera.video, camera.audio, conn.channelOpen]);
  useEffect(() => { peerRef.current?.setPublishAllowed(publishAllowed); }, [publishAllowed, conn.channelOpen]);
  useEffect(() => {
    peerRef.current?.sendJson({ t: "cam", on: camera.status === "on" && publishAllowed, facing: camera.facing });
  }, [camera.status, camera.facing, publishAllowed, conn.channelOpen]);

  // Disconnect in an adult session: suspend and require reconfirmation.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (conn.channelOpen) { wasOpen.current = true; return; }
    if (wasOpen.current && isAdult) { void rpc("withdraw_all_consent", { p_room: roomId }).then(() => { poke(); void refresh(); }); }
  }, [conn.channelOpen, isAdult, roomId, poke, refresh]);

  // ---------------------------------------------------------------- filters & effects
  const [myLive, setMyLive] = useState<{ id: string; strength: number } | null>(null);
  const [sharedLive, setSharedLive] = useState<{ id: string; strength: number } | null>(null);
  const [partnerLive, setPartnerLive] = useState<{ id: string; strength: number } | null>(null);
  const match = room?.match_filters ?? true;
  const effFilter = (seat: Seat | null) => {
    if (!room || !seat) return { id: "original", strength: 100 };
    if (match) return sharedLive ?? { id: room.shared_filter_id, strength: room.shared_strength };
    const m = snap?.members.find((x) => x.seat === seat);
    if (seat === mySeat) return myLive ?? { id: m?.filter_id ?? "original", strength: m?.strength ?? 100 };
    return partnerLive ?? { id: m?.filter_id ?? "original", strength: m?.strength ?? 100 };
  };
  const mine = effFilter(mySeat);
  const theirs = effFilter(partnerSeat);

  const setFilter = (id: string, strength: number, commit: boolean) => {
    if (match) setSharedLive({ id, strength }); else setMyLive({ id, strength });
    peerRef.current?.sendJson({ t: "filter-live", match, id, strength });
    if (!commit) return;
    const p = match ? rpc("update_room_settings", { p_room: roomId, p_patch: { shared_filter_id: id, shared_strength: strength } }) : rpc("set_my_filter", { p_room: roomId, p_filter: id, p_strength: strength });
    void p.then(({ error }) => { if (error) setError(friendlyError(error)); else { poke(); void refresh(); } });
  };
  const setMatch = (v: boolean) => {
    void rpc("update_room_settings", { p_room: roomId, p_patch: { match_filters: v, shared_filter_id: mine.id, shared_strength: mine.strength } })
      .then(({ error }) => { if (error) setError(friendlyError(error)); else { setSharedLive(null); poke(); void refresh(); } });
  };
  // Drop optimistic overrides once the database reflects them.
  useEffect(() => {
    if (!room) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reconcile optimistic state with authority
    if (sharedLive && room.shared_filter_id === sharedLive.id && room.shared_strength === sharedLive.strength) setSharedLive(null);
    const m = snap?.members.find((x) => x.user_id === userId);
    if (myLive && m && m.filter_id === myLive.id && m.strength === myLive.strength) setMyLive(null);
    const p = snap?.members.find((x) => x.user_id !== userId);
    if (partnerLive && p && p.filter_id === partnerLive.id && p.strength === partnerLive.strength) setPartnerLive(null);
  }, [room, snap?.members, sharedLive, myLive, partnerLive, userId]);

  const [fxLive, setFxLive] = useState<EffectsState | null>(null);
  const roomFx = useMemo(() => normalizeEffects(room?.effects), [room?.effects]);
  const fx = fxLive ?? roomFx;
  const fxRef = useRef(fx);
  useEffect(() => { fxRef.current = fx; }, [fx]);
  const fxSeed = useMemo(() => hashSeed(roomId), [roomId]);
  const changeFx = (next: EffectsState) => { setFxLive(next); peerRef.current?.sendJson({ t: "fx", fx: next }); };
  const commitFx = (next: EffectsState) => {
    void rpc("update_room_settings", { p_room: roomId, p_patch: { effects: next } }).then(({ error }) => { if (error) setError(friendlyError(error)); else { poke(); void refresh(); } });
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reconcile optimistic state with authority
    if (fxLive && JSON.stringify(fxLive) === JSON.stringify(roomFx)) setFxLive(null);
  }, [fxLive, roomFx]);

  const overlayRef = useRef<HTMLCanvasElement>(null);
  const anyFxOn = fx.heart.on || fx.floating.on || fx.starlight.on;
  useEffect(() => {
    const c = overlayRef.current;
    if (!c || !anyFxOn) return;
    let stop: (() => void) | null = null;
    let dead = false;
    void startLiveEffects(c, () => ({ fx: fxRef.current, seed: fxSeed }), reduced).then((s) => { if (dead) s(); else stop = s; });
    return () => { dead = true; stop?.(); };
  }, [anyFxOn, fxSeed, reduced]);

  const heartDrag = useRef<{ dx: number; dy: number } | null>(null);
  const onOverlayDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!fx.heart.on) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const halfW = (fx.heart.scale * r.height) / r.width / 2;
    if (Math.abs(x - fx.heart.x) > halfW * 1.2 || Math.abs(y - fx.heart.y) > fx.heart.scale * 0.6) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    heartDrag.current = { dx: fx.heart.x - x, dy: fx.heart.y - y };
  };
  const onOverlayMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!heartDrag.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width + heartDrag.current.dx));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height + heartDrag.current.dy));
    changeFx({ ...fx, heart: { ...fx.heart, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 } });
  };
  const onOverlayUp = () => { if (heartDrag.current) { heartDrag.current = null; commitFx(fxRef.current); } };

  // ---------------------------------------------------------------- capture
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const setLocalVideo = useCallback((v: HTMLVideoElement | null) => { localVideoRef.current = v; }, []);
  const [localVideoEl, setLocalVideoEl] = useState<HTMLVideoElement | null>(null);
  const onLocalVideo = useCallback((v: HTMLVideoElement | null) => { setLocalVideo(v); setLocalVideoEl(v); }, [setLocalVideo]);

  const roundsRef = useRef(new Map<string, Round>());
  const handledRounds = useRef(new Set<string>());
  const halves = useRef(new Map<string, { host?: CanvasImageSource; guest?: CanvasImageSource; mineAcked?: boolean }>());
  const pendingPairs = useRef(new Map<string, HTMLCanvasElement>());
  const finishedRef = useRef(new Set<string>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const captureCancelled = useRef(false);
  const facingRef = useRef(camera.facing);
  useEffect(() => { facingRef.current = camera.facing; }, [camera.facing]);
  const [shots, setShots] = useState<(HTMLCanvasElement | null)[]>([]);
  const [retakeTarget, setRetakeTarget] = useState<number | null>(null);
  const [countdownEnd, setCountdownEnd] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [flash, setFlash] = useState(false);
  const [promptIdx, setPromptIdx] = useState(0);
  const [guide, setGuide] = useState(true);
  const targetShots = room?.target_shots ?? 3;

  useEffect(() => {
    if (countdownEnd === null) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [countdownEnd]);

  const maybeFinish = useCallback((roundId: string) => {
    const h = halves.current.get(roundId);
    if (!isHost || !h?.mineAcked || !pendingPairs.current.has(roundId) || finishedRef.current.has(roundId)) return;
    finishedRef.current.add(roundId);
    void rpc("finish_capture", { p_round: roundId, p_status: "completed" }).then(() => { poke(); void refresh(); });
  }, [isHost, poke, refresh]);

  const tryPair = useCallback(async (roundId: string) => {
    const h = halves.current.get(roundId);
    const r = roundsRef.current.get(roundId);
    if (!h?.host || !h.guest || !r || pendingPairs.current.has(roundId)) return;
    // Both halves belong to the SAME round id, so attempts can never be mixed.
    const pair = await buildPair(h.host, h.guest, normalizeEffects(r.frozen.effects), Number(r.frozen.seed) || 1, Date.parse(r.scheduled_at));
    pendingPairs.current.set(roundId, pair);
    maybeFinish(roundId);
    void refresh();
  }, [maybeFinish, refresh]);

  const storeHalf = useCallback((roundId: string, seat: Seat, img: CanvasImageSource) => {
    const h = halves.current.get(roundId) ?? {};
    h[seat] = img;
    halves.current.set(roundId, h);
    void tryPair(roundId);
  }, [tryPair]);

  const doCapture = useCallback(async (r: Round) => {
    setCountdownEnd(null);
    if (!mySeat) return;
    setFlash(true);
    setTimeout(() => setFlash(false), 250);
    const v = localVideoRef.current;
    if (captureCancelled.current || !v || v.readyState < 2 || document.visibilityState !== "visible") {
      void rpc("finish_capture", { p_round: r.id, p_status: "failed" }).then(() => { poke(); void refresh(); });
      return;
    }
    const fr = r.frozen;
    const f = fr.match_filters ? { filter_id: fr.shared_filter_id, strength: fr.shared_strength } : fr.members?.[mySeat] ?? { filter_id: "original", strength: 100 };
    const half = captureHalf(v, facingRef.current === "user", f.filter_id, f.strength, (Number(fr.seed) || 1) + (mySeat === "host" ? 0 : 7919));
    storeHalf(r.id, mySeat, half);
    try {
      const blob = await canvasToBlob(half, "image/jpeg", 0.92);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await peerRef.current?.sender.send(`frame:${r.id}:${mySeat}`, bytes, "image/jpeg", { roundId: r.id, seat: mySeat });
      const h = halves.current.get(r.id) ?? {};
      h.mineAcked = true;
      halves.current.set(r.id, h);
      maybeFinish(r.id);
    } catch {
      // The deadline marks the round failed; the previous version of this shot is kept.
    }
  }, [mySeat, storeHalf, maybeFinish, poke, refresh]);

  useEffect(() => {
    if (!snap || !mySeat) return;
    for (const r of snap.rounds) {
      roundsRef.current.set(r.id, r);
      if (r.status === "scheduled" && !handledRounds.current.has(r.id)) {
        const fireAt = Date.parse(r.scheduled_at) - offsetRef.current;
        if (fireAt < Date.now() - 2500) continue;
        handledRounds.current.add(r.id);
        captureCancelled.current = false;
        setCountdownEnd(fireAt);
        setPromptIdx((i) => (i + 1) % PROMPTS.length);
        timers.current.push(setTimeout(() => void doCapture(r), Math.max(0, fireAt - Date.now())));
        timers.current.push(setTimeout(() => {
          if (!pendingPairs.current.has(r.id) || !halves.current.get(r.id)?.mineAcked) {
            void rpc("finish_capture", { p_round: r.id, p_status: "failed" }).then(() => { poke(); void refresh(); });
          }
        }, Math.max(0, fireAt - Date.now()) + (isHost ? 15000 : 25000)));
      }
      // Commit a pair only once the database says the round completed on both sides.
      if (r.status === "completed" && pendingPairs.current.has(r.id)) {
        const pair = pendingPairs.current.get(r.id)!;
        pendingPairs.current.delete(r.id);
        setShots((prev) => { const n = [...prev]; n[r.shot_index] = pair; return n; });
        setRetakeTarget((t) => (t === r.shot_index ? null : t));
      }
      if (r.status !== "scheduled" && r.status !== "completed") {
        pendingPairs.current.delete(r.id);
        if (handledRounds.current.has(r.id)) setCountdownEnd(null);
      }
    }
  }, [snap, mySeat, doCapture, isHost, poke, refresh]);

  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  const nextShot = useMemo(() => {
    if (retakeTarget !== null) return retakeTarget;
    for (let i = 0; i < targetShots; i++) if (!shots[i]) return i;
    return null;
  }, [retakeTarget, shots, targetShots]);
  const doneCount = Array.from({ length: targetShots }, (_, i) => shots[i]).filter(Boolean).length;
  const allDone = nextShot === null;
  const activeRound = snap?.rounds.find((r) => r.status === "scheduled") ?? null;
  const lastRound = snap?.rounds[snap.rounds.length - 1] ?? null;

  // ---------------------------------------------------------------- editor sync
  const dateLabel = useMemo(() => new Date().toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }), []);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const editorRef = useRef(editor);
  useEffect(() => { editorRef.current = editor; }, [editor]);
  const [undoDepth, setUndoDepth] = useState(0);
  const history = useRef<EditorState[]>([]);
  useEffect(() => {
    if (allDone && !editorRef.current) setEditor(defaultEditor(targetShots, dateLabel));
  }, [allDone, targetShots, dateLabel]);
  const changeEditor = (next: EditorState) => {
    const cur = editorRef.current;
    if (cur) history.current.push(cur);
    if (history.current.length > 50) history.current.shift();
    const st = { ...next, rev: (cur?.rev ?? 0) + 1, author: mySeat ?? "host" };
    editorRef.current = st;
    setUndoDepth(history.current.length);
    setEditor(st);
    peerRef.current?.sendJson({ t: "editor", state: st });
  };
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return;
    const st = { ...prev, rev: (editorRef.current?.rev ?? 0) + 1, author: mySeat ?? "host" };
    editorRef.current = st;
    setUndoDepth(history.current.length);
    setEditor(st);
    peerRef.current?.sendJson({ t: "editor", state: st });
  };
  const [frontCanvas, setFrontCanvas] = useState<HTMLCanvasElement | null>(null);

  // ---------------------------------------------------------------- notes & reveal
  const [draft, setDraft] = useState("");
  const [myNote, setMyNote] = useState<NoteStatus>("none");
  const [partnerNote, setPartnerNote] = useState<NoteStatus>("none");
  const [myAgree, setMyAgree] = useState(false);
  const [partnerAgree, setPartnerAgree] = useState(false);
  const [partnerText, setPartnerText] = useState<string | null | undefined>(undefined);
  const [myNoteAcked, setMyNoteAcked] = useState(false);
  const [showBack, setShowBack] = useState(true);
  const revealed = partnerText !== undefined && myNoteAcked;
  const sealedText = useRef<string | null>(null);
  const [sealedNote, setSealedNote] = useState<string | null>(null);
  const seal = (t: string | null) => { sealedText.current = t; setSealedNote(t); };
  const noteSent = useRef(false);

  const sendStatus = (s: NoteStatus) => { setMyNote(s); peerRef.current?.sendJson({ t: "note-status", status: s }); };
  useEffect(() => {
    if (myNote === "sealed" || myNote === "skipped") return;
    const s: NoteStatus = draft.trim() ? "writing" : "none";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- broadcast only status, never the draft
    if (s !== myNote) sendStatus(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const trySendNote = useCallback(() => {
    if (!myAgree || !partnerAgree || noteSent.current) return;
    if (peerRef.current?.sendJson({ t: "note", text: sealedText.current })) noteSent.current = true;
  }, [myAgree, partnerAgree]);
  useEffect(() => { trySendNote(); }, [trySendNote, conn.channelOpen]);

  const backCanvas = useMemo(() => {
    if (!frontCanvas || !mySeat) return null;
    const hostId = snap?.members.find((m) => m.seat === "host")?.user_id;
    const guestId = snap?.members.find((m) => m.seat === "guest")?.user_id;
    const hostName = (hostId && snap?.names[hostId]) || "Host";
    const guestName = (guestId && snap?.names[guestId]) || "Guest";
    const mineText = sealedNote;
    const other = revealed ? partnerText ?? null : null;
    return renderBack(frontCanvas.width, frontCanvas.height, {
      hostName, guestName, dateLabel: editor?.date || dateLabel,
      hostNote: revealed ? (mySeat === "host" ? mineText : other) : "Sealed ♡",
      guestNote: revealed ? (mySeat === "guest" ? mineText : other) : "Sealed ♡",
    });
  }, [frontCanvas, mySeat, snap?.members, snap?.names, revealed, partnerText, editor?.date, dateLabel, sealedNote]);

  // ---------------------------------------------------------------- final copies
  const [final, setFinal] = useState<FinalState | null>(null);
  const [finalBusy, setFinalBusy] = useState(false);
  const exportScope = String(editor?.rev ?? 0);
  const exportApproved = !isAdult || consentCount("export", exportScope) >= 2;

  const renderAndSend = useCallback(async (rev: number) => {
    const ed = editorRef.current;
    if (!ed || ed.rev !== rev || !room || !peerRef.current) return;
    if (isAdult && consentCount("export", String(rev)) < 2) return;
    setFinalBusy(true);
    try {
      await ensureFonts();
      const front = renderFront(room.layout as Layout, ed, shots);
      const strip = new Uint8Array(await (await canvasToBlob(front)).arrayBuffer());
      let postcard: Uint8Array | undefined;
      if (revealed && backCanvas) {
        const back = renderBack(front.width, front.height, {
          hostName: (snap?.names[snap.members.find((m) => m.seat === "host")?.user_id ?? ""]) || "Host",
          guestName: (snap?.names[snap.members.find((m) => m.seat === "guest")?.user_id ?? ""]) || "Guest",
          dateLabel: ed.date || dateLabel,
          hostNote: mySeat === "host" ? sealedText.current : partnerText ?? null,
          guestNote: mySeat === "guest" ? sealedText.current : partnerText ?? null,
        });
        postcard = new Uint8Array(await (await canvasToBlob(renderPostcardSpread(front, back))).arrayBuffer());
      }
      setFinal({ rev, withPostcard: Boolean(postcard), strip, postcard, partnerHas: false });
      await peerRef.current.sender.send(`final:${rev}:strip`, strip, "image/png", { rev, postcard: Boolean(postcard) });
      if (postcard) await peerRef.current.sender.send(`final:${rev}:postcard`, postcard, "image/png", { rev });
      setFinal((f) => (f && f.rev === rev ? { ...f, partnerHas: true } : f));
    } catch {
      setFinal((f) => (f ? { ...f, error: "Your partner’s copy didn’t arrive. Your copy is ready — tap Send again to retry." } : f));
    } finally {
      setFinalBusy(false);
    }
  }, [room, isAdult, consentCount, shots, revealed, backCanvas, snap, mySeat, partnerText, dateLabel]);

  const requestFinal = () => {
    if (!editor) return;
    if (isHost) void renderAndSend(editor.rev);
    else { setFinalBusy(true); peerRef.current?.sendJson({ t: "final-request", rev: editor.rev }); setTimeout(() => setFinalBusy(false), 15000); }
  };

  // ---------------------------------------------------------------- peer messages
  useEffect(() => {
  handlers.current.onChannelOpen = () => {
    const p = peerRef.current;
    if (!p) return;
    p.sendJson({ t: "cam", on: camera.status === "on" && publishAllowed, facing: camera.facing });
    p.sendJson({ t: "note-status", status: myNote });
    if (myAgree) p.sendJson({ t: "reveal-agree", agree: true });
    if (editorRef.current) p.sendJson({ t: "editor", state: editorRef.current });
    if (fxLive) p.sendJson({ t: "fx", fx: fxLive });
  };
  handlers.current.onMessage = (m) => {
    switch (m.t) {
      case "cam": setPartnerCam({ on: Boolean(m.on), facing: String(m.facing ?? "user") }); break;
      case "filter-live": {
        const v = { id: getFilter(String(m.id)).id, strength: Math.max(0, Math.min(100, Number(m.strength) || 0)) };
        if (m.match) setSharedLive(v); else setPartnerLive(v);
        break;
      }
      case "fx": setFxLive(normalizeEffects(m.fx)); break;
      case "editor": {
        const st = m.state as EditorState;
        const cur = editorRef.current;
        if (!st || typeof st.rev !== "number" || !Array.isArray(st.order)) break;
        if (!cur || st.rev > cur.rev || (st.rev === cur.rev && st.author === "host" && cur.author !== "host")) { editorRef.current = st; setEditor(st); }
        break;
      }
      case "note-status": setPartnerNote((["writing", "sealed", "skipped", "none"].includes(String(m.status)) ? m.status : "none") as NoteStatus); break;
      case "reveal-agree": setPartnerAgree(Boolean(m.agree)); break;
      case "note": {
        const text = typeof m.text === "string" ? clampGraphemes(m.text, NOTE_LIMIT) : null;
        setPartnerText(text);
        peerRef.current?.sendJson({ t: "note-ack" });
        break;
      }
      case "note-ack": setMyNoteAcked(true); break;
      case "final-request": if (isHost && typeof m.rev === "number") void renderAndSend(m.rev); break;
    }
  };
  handlers.current.onFile = (r) => {
    const parts = r.key.split(":");
    if (parts[0] === "frame" && parts.length === 3 && (parts[2] === "host" || parts[2] === "guest") && parts[2] !== mySeat) {
      void createImageBitmap(new Blob([r.bytes as BlobPart], { type: r.mime })).then((bmp) => storeHalf(parts[1], parts[2] as Seat, bmp)).catch(() => undefined);
    } else if (parts[0] === "final" && !isHost) {
      const rev = Number(parts[1]);
      setFinalBusy(false);
      setFinal((f) => {
        const base: FinalState = f && f.rev === rev ? f : { rev, withPostcard: Boolean(r.meta.postcard), partnerHas: true };
        return parts[2] === "strip" ? { ...base, strip: r.bytes, withPostcard: Boolean(r.meta.postcard) || base.withPostcard, partnerHas: true } : { ...base, postcard: r.bytes, partnerHas: true };
      });
    }
  };

  });

  // ---------------------------------------------------------------- actions
  const act = async (fn: string, args: Record<string, unknown>) => {
    setError(null);
    const { error } = await rpc(fn, args);
    if (error) setError(friendlyError(error));
    poke();
    void refresh();
    return !error;
  };
  const stopSharing = () => {
    // Local first: works even if the network or database is down.
    setStoppedSharing(true);
    captureCancelled.current = true;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setCountdownEnd(null);
    camera.stop();
    peerRef.current?.setPublishAllowed(false);
    void rpc("withdraw_all_consent", { p_room: roomId }).then(() => { poke(); void refresh(); });
  };
  const saveToStrips = async () => {
    if (!final?.strip || isAdult || !room) return;
    // eslint-disable-next-line react-hooks/purity -- runs in a click handler, not during render
    await stripsDb.save({ id: crypto.randomUUID(), title: room.title, createdAt: Date.now(), strip: new Blob([final.strip as BlobPart], { type: "image/png" }), postcard: final.postcard ? new Blob([final.postcard as BlobPart], { type: "image/png" }) : null });
    setSaved(true);
  };
  const [saved, setSaved] = useState(false);
  const [blockReason, setBlockReason] = useState("");

  // ---------------------------------------------------------------- render guards
  if (state.status === "loading") return <Centered><p role="status">Opening your booth…</p></Centered>;
  if (state.status === "missing") {
    return <Centered><h1 className="text-3xl">This booth isn’t available</h1><p className="mt-2 text-ink-soft">It may have ended, or you’re not one of its two members.</p><Link className="btn btn-primary mt-6" href="/dashboard">Go to my dashboard</Link></Centered>;
  }
  if (state.status === "error" || !snap || !room) return <Centered><h1 className="text-3xl">We couldn’t load this booth</h1><button className="btn btn-primary mt-6" onClick={() => void refresh()}>Try again</button></Centered>;
  if (!me) return <Centered><h1 className="text-3xl">You’re no longer in this booth</h1><Link className="btn btn-primary mt-6" href="/dashboard">Go to my dashboard</Link></Centered>;
  if (room.status === "ended" || new Date(room.expires_at) <= new Date()) {
    return <Centered><h1 className="text-3xl">This booth has ended</h1><p className="mt-2 text-ink-soft">{final?.strip ? "You can still download your copy below." : "Create a new room to take more photos."}</p>
      {final?.strip && <button className="btn btn-secondary mt-4" onClick={() => downloadBlob(new Blob([final.strip as BlobPart], { type: "image/png" }), "klikilig-strip.png")}>Download photo strip</button>}
      <Link className="btn btn-primary mt-4" href="/dashboard">Go to my dashboard</Link></Centered>;
  }

  const myCamOn = camera.status === "on";
  const remoteUsable = partnerCam.on && ["connected", "completed"].includes(conn.ice) && Boolean(remoteStream?.getVideoTracks().length);
  const bothCams = myCamOn && remoteUsable && publishAllowed;
  const bothReady = Boolean(me.ready && partner?.ready);
  const captureConsentOk = !isAdult || (nextShot !== null && consentCount("capture", String(nextShot)) >= 2);
  const canStart = isHost && bothCams && bothReady && conn.channelOpen && !activeRound && nextShot !== null && captureConsentOk;
  const phase: "waiting" | "connect" | "ready" | "shutter" | "edit" =
    !partner ? "waiting" : allDone ? "edit" : !bothCams || !conn.channelOpen ? "connect" : bothReady ? "shutter" : "ready";
  const secondsLeft = countdownEnd ? Math.max(0, Math.ceil((countdownEnd - now) / 1000)) : null;
  const seatLabel = (s: Seat) => (s === mySeat ? "You" : (partner && snap.names[partner.user_id]) || (s === "host" ? "Host" : "Guest"));
  const partnerStatus = !partner ? "Waiting for your partner" : !partnerOnline ? "Partner offline" : conn.ice === "disconnected" || conn.ice === "checking" ? "Reconnecting…" : remoteUsable ? (partner.ready ? "Ready" : "Connected") : "Camera off";

  const tileFor = (seat: Seat) => {
    const local = seat === mySeat;
    const f = local ? mine : theirs;
    const m = snap.members.find((x) => x.seat === seat);
    const badge = m?.ready ? <span className="rounded-full bg-cherry px-2 py-1 text-xs font-bold text-white">✓ Ready</span> : null;
    if (local) {
      return (
        <CameraTile key={seat} stream={myCamOn ? camera.stream : null} mirror={camera.facing === "user"} filterId={f.id} strength={f.strength}
          label={`${seatLabel(seat)} · ${seat === "host" ? "left" : "right"}`} badge={badge} onVideo={onLocalVideo}
          placeholder={camera.status === "error" && camera.error ? (
            <>
              <p className="font-semibold">{CAMERA_ERROR_TEXT[camera.error].title}</p>
              <p className="text-xs opacity-90">{CAMERA_ERROR_TEXT[camera.error].help}</p>
              <button className="btn btn-primary !min-h-10 text-sm" onClick={() => void camera.start()}>Try again</button>
            </>
          ) : isAdult && stoppedSharing ? (
            <>
              <p className="text-sm">You stopped sharing.</p>
              <button className="btn btn-primary !min-h-10 text-sm" onClick={() => { setStoppedSharing(false); void camera.start(); }}>Turn my camera back on</button>
            </>
          ) : (
            <>
              <span className="text-3xl" aria-hidden>📷</span>
              <button className="btn btn-primary !min-h-10 text-sm" onClick={() => void camera.start()} disabled={camera.status === "starting"}>
                {camera.status === "starting" ? "Starting…" : "Enable my camera"}
              </button>
              <p className="text-xs opacity-80">Voice starts muted.</p>
            </>
          )} />
      );
    }
    return (
      <CameraTile key={seat} stream={remoteUsable ? remoteStream : null} muted={false} mirror={partnerCam.facing === "user"} filterId={f.id} strength={f.strength}
        label={`${seatLabel(seat)} · ${seat === "host" ? "left" : "right"}`} badge={badge}
        placeholder={<><span className="text-3xl" aria-hidden>{partner ? "⏳" : "💌"}</span><p className="text-sm">{!partner ? "Waiting for your partner" : partnerStatus}</p>
          {!partner && isHost && <button className="btn btn-primary !min-h-10 text-sm" onClick={() => setInviteOpen(true)}>Invite your person</button>}
          {partner && partnerOnline && !partnerCam.on && <p className="text-xs opacity-80">Their camera is off.</p>}
          {partner && !partnerOnline && <p className="text-xs opacity-80">They’ll reconnect when they open the booth.</p>}</>} />
    );
  };

  const primary = (() => {
    if (phase === "waiting") return isHost ? <button className="btn btn-primary w-full text-lg" onClick={() => setInviteOpen(true)}>Invite your person</button> : <p className="text-center text-ink-soft">Waiting for the host…</p>;
    if (phase === "edit") return null;
    if (!myCamOn) return <button className="btn btn-primary w-full text-lg" onClick={() => void camera.start()} disabled={camera.status === "starting"}>{camera.status === "starting" ? "Starting camera…" : "Enable my camera"}</button>;
    if (phase === "connect") return <p className="text-center font-semibold text-ink-soft" role="status">{isAdult && !liveBoth ? "Both of you need to agree to share cameras." : partnerStatus === "Camera off" ? "Waiting for your partner’s camera…" : "Connecting cameras…"}</p>;
    if (activeRound) return <p className="text-center text-lg font-semibold" role="status">Smile! {secondsLeft ?? ""}</p>;
    if (isAdult && !captureConsentOk) {
      const mineOk = nextShot !== null && hasMine("capture", String(nextShot));
      return <button className="btn btn-primary w-full" onClick={() => void act("set_consent", { p_room: roomId, p_purpose: "capture", p_scope: String(nextShot), p_granted: !mineOk })}>
        {mineOk ? "Waiting for your partner to agree to this shot (tap to withdraw)" : `I agree to take photo ${(nextShot ?? 0) + 1}`}</button>;
    }
    if (phase === "ready" || !isHost) {
      return (
        <div className="grid gap-2">
          <button className={`btn w-full text-lg ${me.ready ? "btn-secondary" : "btn-primary"}`} aria-pressed={me.ready} onClick={() => void act("set_ready", { p_room: roomId, p_ready: !me.ready })}>
            {me.ready ? "✓ I’m ready (tap to undo)" : "I’m ready"}
          </button>
          <p className="text-center text-sm text-ink-soft" role="status">{bothReady ? (isHost ? "" : "Both ready — the host starts the countdown.") : partner?.ready ? "Your partner is ready." : "Waiting for your partner to be ready."}</p>
        </div>
      );
    }
    return (
      <div className="grid gap-2">
        <button className="btn btn-primary h-16 w-full text-xl" disabled={!canStart} onClick={() => void act("schedule_capture", { p_room: roomId, p_shot_index: nextShot })}>
          📸 Start countdown {retakeTarget !== null ? `(retake photo ${retakeTarget + 1})` : ""}
        </button>
        <button className="btn-ghost rounded-full text-sm" onClick={() => void act("set_ready", { p_room: roomId, p_ready: false })}>I’m not ready</button>
      </div>
    );
  })();

  return (
    <div className="min-h-dvh pb-32 lg:pb-8">
      <header className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:px-6">
        <Link href="/dashboard" className="flex items-center gap-2" aria-label="Back to dashboard"><StampMark size={32} /><span className="hidden font-serif text-xl sm:inline">Klikilig</span></Link>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate font-serif text-lg">{room.title}{isAdult && <span className="ml-2 rounded-full bg-burgundy px-2 py-0.5 align-middle font-sans text-xs text-cream">Private</span>}</p>
          <p className="text-xs text-ink-soft" role="status" aria-live="polite">
            {phase === "waiting" ? "Your booth is ready · Waiting for your partner" : partnerStatus}
            {rt === "error" && " · Live updates paused — retrying"}
          </p>
        </div>
        <button className="btn btn-secondary !min-h-11 !px-3 text-sm" onClick={() => setMenuOpen(true)} aria-label="Room options">⋯</button>
      </header>

      {error && <div className="mx-auto max-w-7xl px-3 sm:px-6"><Notice tone="error">{error}</Notice></div>}

      <main id="main" className="mx-auto grid max-w-7xl gap-5 px-3 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Cameras" className="min-w-0">
          {/* Host always left, guest always right — on every device and in every export. */}
          <div className="relative grid grid-cols-2 overflow-hidden rounded-2xl border-4 border-ivory shadow-xl sm:rounded-3xl">
            {tileFor("host")}
            {tileFor("guest")}
            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-ivory/70" aria-hidden />
            {guide && phase !== "edit" && (
              <svg viewBox="0 0 150 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
                <path d="M75 78 C60 66 52 58 52 49 C52 42 57 37 63 37 C68 37 72 40 75 45" fill="none" stroke="white" strokeOpacity=".75" strokeWidth=".7" strokeDasharray="2 1.5" />
                <path d="M75 78 C90 66 98 58 98 49 C98 42 93 37 87 37 C82 37 78 40 75 45" fill="none" stroke="white" strokeOpacity=".75" strokeWidth=".7" strokeDasharray="2 1.5" />
              </svg>
            )}
            {anyFxOn && <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />}
            {fx.heart.on && phase !== "edit" && (
              <div className="absolute inset-0 touch-none" onPointerDown={onOverlayDown} onPointerMove={onOverlayMove} onPointerUp={onOverlayUp} onPointerCancel={onOverlayUp}
                aria-label="Drag the shared heart" />
            )}
            {secondsLeft !== null && secondsLeft > 0 && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-live="assertive">
                <span className="font-serif text-8xl text-white drop-shadow-[0_4px_12px_rgba(67,24,32,.8)] sm:text-9xl">{secondsLeft}</span>
              </div>
            )}
            {flash && <div className="pointer-events-none absolute inset-0 bg-white/80" aria-hidden />}
          </div>

          {phase !== "edit" && (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                {myCamOn && camera.micAvailable && <button className="btn btn-secondary !min-h-11 !px-3" onClick={camera.toggleMic} aria-pressed={camera.micOn}>{camera.micOn ? "🎙️ Mute" : "🔇 Unmute voice"}</button>}
                {myCamOn && !camera.micAvailable && <span className="text-ink-soft">No microphone — video only</span>}
                {myCamOn && <button className="btn btn-secondary !min-h-11 !px-3" onClick={camera.switchCamera} aria-label="Switch camera">🔄 Switch</button>}
                {myCamOn && !isAdult && <button className="btn btn-ghost !min-h-11 rounded-full" onClick={camera.stop}>Turn camera off</button>}
                <label className="ml-auto flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-cherry" checked={guide} onChange={(e) => setGuide(e.target.checked)} />Pose guide</label>
                {isHost && (
                  <label className="flex items-center gap-2">Timer
                    <select className="field !min-h-10 !w-auto !py-1" value={room.countdown_seconds} disabled={!!activeRound}
                      onChange={(e) => void act("update_room_settings", { p_room: roomId, p_patch: { countdown_seconds: Number(e.target.value) } })}>
                      {[3, 5, 10].map((s) => <option key={s} value={s}>{s}s</option>)}
                    </select>
                  </label>
                )}
                {isHost && doneCount === 0 && !activeRound && (
                  <label className="flex items-center gap-2">Layout
                    <select className="field !min-h-10 !w-auto !py-1" value={room.layout}
                      onChange={(e) => void act("update_room_settings", { p_room: roomId, p_patch: { layout: e.target.value } })}>
                      <option value="strip3">3-photo strip</option><option value="strip4">4-photo strip</option><option value="polaroid">Polaroid</option><option value="square">Square</option>
                    </select>
                  </label>
                )}
              </div>
              {phase !== "waiting" && <p className="mt-2 text-center font-[family-name:var(--font-hand)] text-2xl text-cherry">{PROMPTS[promptIdx]}</p>}
              {lastRound?.status === "failed" && !activeRound && <Notice tone="error">That shot didn’t come through (a device may have gone to the background or disconnected). Both tap Ready to try again — your earlier photos are safe.</Notice>}

              {isAdult && (
                <div className="mt-3 rounded-2xl border border-cherry/40 bg-blush p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {!hasMine("live_media", "") ? (
                      <button className="btn btn-primary !min-h-11" onClick={() => { setStoppedSharing(false); void act("set_consent", { p_room: roomId, p_purpose: "live_media", p_scope: "", p_granted: true }); }}>Share my camera with my partner</button>
                    ) : <span className="font-semibold">{liveBoth ? "✓ Both agreed to share cameras" : "✓ You agreed · waiting for your partner"}</span>}
                    <button className="btn !min-h-11 bg-burgundy text-white" onClick={stopSharing}>■ Stop sharing</button>
                  </div>
                  <p className="mt-2 text-xs">Your partner can still take screenshots or record their screen.</p>
                </div>
              )}

              <div className="mt-4 rounded-3xl bg-ivory p-3 shadow-sm sm:p-4">
                <div role="tablist" aria-label="Photo style" className="mb-3 flex gap-2">
                  <button role="tab" aria-selected={tab === "filters"} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === "filters" ? "bg-burgundy text-cream" : "bg-white"}`} onClick={() => setTab("filters")}>Filters</button>
                  <button role="tab" aria-selected={tab === "effects"} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === "effects" ? "bg-burgundy text-cream" : "bg-white"}`} onClick={() => setTab("effects")}>3D Effects</button>
                </div>
                {tab === "filters" ? (
                  <FilterTray filterId={mine.id} strength={mine.strength} match={match} disabled={!!activeRound}
                    onFilter={(id) => setFilter(id, mine.strength, true)} onStrength={(v) => setFilter(mine.id, v, false)} onStrengthCommit={(v) => setFilter(mine.id, v, true)}
                    onMatch={setMatch} video={localVideoEl} mirror={camera.facing === "user"} partnerFilterName={partner ? getFilter(theirs.id).name : undefined} />
                ) : (
                  <EffectsPanel fx={fx} disabled={!!activeRound} onChange={changeFx} onCommit={commitFx} />
                )}
              </div>
            </>
          )}

          {phase === "edit" && editor && (
            <section aria-labelledby="edit-title" className="mt-5 space-y-6">
              <h2 id="edit-title" className="text-3xl">Your strip</h2>
              <StripEditor layout={room.layout as Layout} editor={editor} shots={shots} onChange={changeEditor} onUndo={undo} canUndo={undoDepth > 0}
                onRetake={(i) => { setRetakeTarget(i); window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" }); }} onFront={setFrontCanvas} />

              <section aria-labelledby="notes-title" className="rounded-3xl bg-ivory p-4 sm:p-6">
                <h2 id="notes-title" className="text-3xl">Secret notes</h2>
                {!revealed ? (
                  <>
                    <label htmlFor="note" className="mt-3 block font-[family-name:var(--font-hand)] text-2xl text-cherry">If you were here right now, I’d…</label>
                    <textarea id="note" rows={3} className="field mt-2 font-[family-name:var(--font-hand)] text-2xl" value={draft} disabled={myNote === "sealed" || myNote === "skipped"}
                      onChange={(e) => setDraft(clampGraphemes(e.target.value, NOTE_LIMIT))} aria-describedby="note-count" />
                    <div className="mt-1 flex justify-between text-sm text-ink-soft">
                      <span id="note-count">{countGraphemes(draft)} / {NOTE_LIMIT}</span>
                      <span>Only you can see this until you both turn it over.</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {myNote === "sealed" || myNote === "skipped" ? (
                        !myAgree && <button className="btn btn-secondary" onClick={() => { seal(null); sendStatus(draft.trim() ? "writing" : "none"); }}>Edit my note</button>
                      ) : (
                        <>
                          <button className="btn btn-primary" disabled={!draft.trim()} onClick={() => { seal(draft.trim()); sendStatus("sealed"); }}>Seal my note 💌</button>
                          <button className="btn btn-secondary" onClick={() => { seal(null); sendStatus("skipped"); }}>Skip</button>
                        </>
                      )}
                    </div>
                    <p className="mt-3 text-sm" role="status">
                      You: <strong>{myNote === "sealed" ? "Sealed" : myNote === "skipped" ? "Skipped" : myNote === "writing" ? "Writing" : "Not started"}</strong> ·{" "}
                      {seatLabel(partnerSeat ?? "guest")}: <strong>{partnerNote === "sealed" ? "Sealed" : partnerNote === "skipped" ? "Skipped" : partnerNote === "writing" ? "Writing…" : "Not started"}</strong>
                    </p>
                    {(myNote === "sealed" || myNote === "skipped") && (partnerNote === "sealed" || partnerNote === "skipped") && (
                      <div className="mt-4">
                        <button className="btn btn-primary w-full text-lg" disabled={myAgree || !conn.channelOpen}
                          onClick={() => { setMyAgree(true); peerRef.current?.sendJson({ t: "reveal-agree", agree: true }); }}>
                          {myAgree ? (partnerAgree ? "Turning it over…" : "Waiting for your partner to turn it over…") : "Turn it over"}
                        </button>
                        {!myAgree && partnerAgree && <p className="mt-2 text-center text-sm">Your partner is ready to turn it over.</p>}
                      </div>
                    )}
                  </>
                ) : <p className="mt-2 text-ink-soft">You both turned it over ♡</p>}
                {frontCanvas && (
                  <div className="mt-4">
                    <PostcardFlip3D front={frontCanvas} back={backCanvas} flipped={revealed && showBack} hearts={revealed} tilt
                      className="mx-auto max-h-[70dvh] w-full max-w-xl"
                      description={revealed && showBack ? `Postcard back. Your partner wrote: ${partnerText ?? "nothing — they kept it secret"}.` : "Postcard front: your photo strip."} />
                    {revealed && <button className="btn btn-secondary mx-auto mt-2 flex" onClick={() => setShowBack((b) => !b)}>{showBack ? "Show the front" : "Show the back"}</button>}
                  </div>
                )}
              </section>

              <section aria-labelledby="dl-title" className="rounded-3xl bg-ivory p-4 sm:p-6">
                <h2 id="dl-title" className="text-3xl">Keep it</h2>
                {isAdult && (
                  <div className="mt-3 rounded-2xl border border-cherry/40 bg-blush p-3 text-sm">
                    <p>Downloads need both of you to approve <strong>this exact version</strong>. Any edit needs a new approval. Each of you controls your own downloaded file.</p>
                    <button className="btn btn-primary mt-2" onClick={() => void act("set_consent", { p_room: roomId, p_purpose: "export", p_scope: exportScope, p_granted: !hasMine("export", exportScope) })}>
                      {hasMine("export", exportScope) ? (exportApproved ? "✓ Both approved this version" : "Approved · waiting for partner (tap to withdraw)") : "Approve this version for download"}
                    </button>
                  </div>
                )}
                {(!final || final.rev !== editor.rev || (revealed && !final.withPostcard)) ? (
                  <>
                    {final && final.rev !== editor.rev && <p className="mt-2 text-sm text-ink-soft">You changed the strip since your last copies — make new ones.</p>}
                    <button className="btn btn-primary mt-3 w-full" onClick={requestFinal} disabled={finalBusy || !conn.channelOpen || !exportApproved} aria-busy={finalBusy}>
                      {finalBusy ? "Making your copies…" : revealed ? "Make our copies (strip + postcard)" : "Make our copies"}
                    </button>
                    {!revealed && <p className="mt-2 text-sm text-ink-soft">Tip: turn the postcard over first to include the back.</p>}
                  </>
                ) : (
                  <>
                    <p className="mt-2 font-semibold" role="status">{final.partnerHas ? "✓ Both copies ready — identical files on both devices." : "Sending your partner’s copy…"}</p>
                    {final.error && <p className="error-text mt-1">{final.error} <button className="underline" onClick={requestFinal}>Send again</button></p>}
                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      <button className="btn btn-primary" disabled={!final.strip} onClick={() => downloadBlob(new Blob([final.strip as BlobPart], { type: "image/png" }), `klikilig-strip-${editor.rev}.png`)}>Download photo strip</button>
                      <button className="btn btn-secondary" disabled={!final.postcard} onClick={() => downloadBlob(new Blob([final.postcard as BlobPart], { type: "image/png" }), `klikilig-postcard-${editor.rev}.png`)}>Download postcard</button>
                      {!isAdult && <button className="btn btn-secondary" disabled={!final.strip || saved} onClick={() => void saveToStrips()}>{saved ? "✓ Saved on this device" : "Save to My Strips"}</button>}
                    </div>
                    {isAdult && <p className="mt-2 text-xs text-ink-soft">Each of you controls your downloaded file.</p>}
                  </>
                )}
              </section>
            </section>
          )}
        </section>

        {/* Developing strip: desktop panel, mobile expandable */}
        <aside aria-label="Photo strip progress" className="lg:sticky lg:top-4 lg:self-start">
          <details className="rounded-3xl bg-blush p-4 lg:open:block" open>
            <summary className="cursor-pointer list-none font-semibold">
              <span className="font-serif text-xl">Your strip</span> <span className="ml-2 text-sm text-ink-soft">{doneCount} of {targetShots} photos</span>
            </summary>
            <ol className="mt-3 grid gap-2">
              {Array.from({ length: targetShots }, (_, i) => (
                <li key={i} className={`relative overflow-hidden rounded-xl border-2 ${nextShot === i && phase !== "edit" ? "border-cherry" : "border-ivory"} bg-ivory`}>
                  {shots[i] ? <ShotPreview canvas={shots[i]!} /> : <div className="grid aspect-[3/2] place-items-center text-sm text-ink-soft">{nextShot === i ? "Next photo" : `Photo ${i + 1}`}</div>}
                  {shots[i] && phase !== "edit" && <button className="absolute bottom-1 right-1 rounded-full bg-ivory/90 px-3 py-1 text-xs font-semibold" onClick={() => setRetakeTarget(i)}>Retake</button>}
                </li>
              ))}
            </ol>
            {retakeTarget !== null && <p className="mt-2 text-sm">Retaking photo {retakeTarget + 1}. The current one stays until the new one is done. <button className="underline" onClick={() => setRetakeTarget(null)}>Cancel</button></p>}
          </details>
        </aside>
      </main>

      {primary && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-rose bg-cream/95 px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:static lg:mx-auto lg:mt-4 lg:max-w-7xl lg:border-0 lg:bg-transparent lg:px-6">
          <div className="mx-auto max-w-xl lg:mx-0 lg:max-w-[calc(100%-360px)]">{primary}</div>
        </div>
      )}

      <InviteSheet open={inviteOpen} onClose={() => setInviteOpen(false)} roomId={roomId} guestJoined={Boolean(partner)} expiresAt={room.expires_at} />

      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} title="Room options" labelledBy="menu-title">
        <p className="text-sm text-ink-soft">Expires {new Date(room.expires_at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}. You’re the {isHost ? "host (left)" : "guest (right)"}.</p>
        <div className="mt-4 grid gap-2">
          {isHost && !partner && <button className="btn btn-secondary" onClick={() => { setMenuOpen(false); setInviteOpen(true); }}>Invite partner</button>}
          <Link className="btn btn-secondary" href="/dashboard">Back to dashboard</Link>
          {isHost
            ? <button className="btn btn-secondary" onClick={async () => { if (confirm("End this room? Both of you will be disconnected. Anything not downloaded or saved will be gone.")) { if (await act("end_room", { p_room: roomId })) router.replace("/dashboard"); } }}>End room</button>
            : <button className="btn btn-secondary" onClick={async () => { if (confirm("Leave this room? Anything not downloaded or saved will be gone on this device.")) { if (await act("leave_room", { p_room: roomId })) router.replace("/dashboard"); } }}>Leave room</button>}
          {partner && (
            <details className="rounded-2xl border border-rose p-3">
              <summary className="cursor-pointer font-semibold">Block or report your partner</summary>
              <p className="mt-2 text-sm text-ink-soft">They’ll be removed from this room and can’t join your rooms again. No photos are attached to a report.</p>
              <label htmlFor="reason" className="label mt-2">What happened? (optional)</label>
              <textarea id="reason" className="field" maxLength={500} value={blockReason} onChange={(e) => setBlockReason(e.target.value)} />
              <button className="btn btn-primary mt-2 w-full" onClick={async () => { stopSharing(); if (await act("block_partner", { p_room: roomId, p_reason: blockReason || null })) router.replace("/dashboard"); }}>Block{blockReason ? " and report" : ""}</button>
            </details>
          )}
        </div>
      </Dialog>
    </div>
  );
}

function ShotPreview({ canvas }: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = 300; c.height = 200;
    c.getContext("2d")!.drawImage(canvas, 0, 0, 300, 200);
  }, [canvas]);
  return <canvas ref={ref} className="block aspect-[3/2] w-full" role="img" aria-label="Captured photo pair" />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <main id="main" className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center px-4 text-center">{children}</main>;
}
