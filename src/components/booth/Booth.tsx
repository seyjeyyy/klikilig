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
  buildGroup, canvasToBlob, captureTile, defaultEditor, ensureFonts, groupRows, renderBack, renderFront, renderPostcardSpread,
  sanitizeEditor, shotAspect, type EditorState, type Layout,
} from "@/lib/booth/compose";
import { anyEffect, normalizeEffects, startLiveEffects, type EffectsState } from "@/lib/booth/effects";
import { MeshSession, type LinkState, type SignalMsg } from "@/lib/booth/peer";
import { commitShot, emptyStrip, groupChanged, mergeRetake, nextShotIndex, NO_RETAKE, sanitizeRetake, type Retake } from "@/lib/booth/strip";
import type { Received } from "@/lib/booth/transfer";
import { friendlyError } from "@/lib/errors";
import { getFilter } from "@/lib/filters";
import { clampGraphemes, countGraphemes, NOTE_LIMIT } from "@/lib/graphemes";
import { downloadBlob, stripsDb } from "@/lib/strips-db";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { Avatar } from "@/components/Avatar";
import { Camera, Envelope, Mic, Switch } from "@/components/Shapes";
import { CameraTile } from "./CameraTile";
import { InviteSheet } from "./InviteSheet";
import { StripEditor } from "./StripEditor";
import { AccessoryTray, EffectsPanel, FilterTray } from "./Trays";
import { drawAccessory, isAccessorySet } from "@/lib/booth/accessories";
import { getPrefs, playSound, vibrate } from "@/lib/prefs";
import { detectPose, lerpPose, loadFaceTracker, sanitizePose, type FacePose } from "@/lib/booth/face";
import { CAMERA_ERROR_TEXT, useCamera } from "./useCamera";
import { useRoomSnapshot, type Member, type Round } from "./useRoomSnapshot";

const PROMPTS_PAIR = ["Look toward the middle", "Make your partner laugh", "Half-heart — line it up!", "Your best ‘miss you’ face", "Both point at each other", "Pretend you’re sharing a secret"];
const PROMPTS_GROUP = ["Everyone wave!", "Group hug pose", "Peace signs", "Silly faces!", "Point at someone", "Your best ‘miss you’ face", "Act surprised!", "Hearts with your hands"];
const NOTE_STATUSES = ["writing", "sealed", "skipped", "none"] as const;
type NoteStatus = (typeof NOTE_STATUSES)[number];
type FinalState = { rev: number; withPostcard: boolean; strip?: Uint8Array; postcard?: Uint8Array; delivered: number; total: number; error?: string };
type Live = { id: string; strength: number };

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
const done = (s: NoteStatus | undefined) => s === "sealed" || s === "skipped";

function BoothInner({ roomId, userId }: { roomId: string; userId: string }) {
  const search = useSearchParams();
  const router = useRouter();
  const { state, refresh } = useRoomSnapshot(roomId, true);
  const snap = state.status === "ready" ? state.snap : null;
  const room = snap?.room ?? null;
  const members = useMemo(() => snap?.members ?? [], [snap?.members]);
  const me = members.find((m) => m.user_id === userId) ?? null;
  const others = useMemo(() => members.filter((m) => m.user_id !== userId), [members, userId]);
  const myPos = me?.position ?? null;
  const isHost = me?.seat === "host";
  const isAdult = room?.mode === "adult";
  const maxMembers = room?.max_members ?? 2;
  const isGroup = maxMembers > 2;
  const camera = useCamera();
  const reduced = useReducedMotion();
  const nameOf = useCallback((m: Member | undefined | null) => {
    if (!m) return "Someone";
    if (m.user_id === userId) return "You";
    return snap?.names[m.user_id] || (m.seat === "host" ? "Host" : `Guest ${m.position}`);
  }, [snap?.names, userId]);
  const avatarOf = (m: Member, size = 24) => <Avatar name={nameOf(m) === "You" ? snap?.names[m.user_id] : nameOf(m)} color={snap?.avatars[m.user_id]} size={size} />;

  const [error, setError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(search.get("invite") === "1");
  const [menuOpen, setMenuOpen] = useState(false);
  const [tab, setTab] = useState<"filters" | "effects" | "face">("filters");

  // ---------------------------------------------------------------- realtime + mesh
  const meshRef = useRef<MeshSession | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const [streams, setStreams] = useState<Record<string, MediaStream | null>>({});
  const [links, setLinks] = useState<Record<string, LinkState>>({});
  const [rt, setRt] = useState<"connecting" | "live" | "error">("connecting");
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [cams, setCams] = useState<Record<string, { on: boolean; facing: string }>>({});
  const handlers = useRef<{ onMessage: (u: string, m: Record<string, unknown>) => void; onFile: (u: string, r: Received) => void; onChannelOpen: (u: string) => void }>({ onMessage: () => {}, onFile: () => {}, onChannelOpen: () => {} });

  const poke = useCallback(() => { void channelRef.current?.send({ type: "broadcast", event: "poke", payload: {} }); }, []);
  const hasSeat = myPos !== null;

  useEffect(() => {
    if (!hasSeat) return;
    let cancelled = false;
    const sb = getBrowserSupabase();
    const mesh = new MeshSession(userId, myPos ?? 0, [{ urls: ["stun:stun.l.google.com:19302"] }], {
      onRemoteStream: (u, s) => setStreams((prev) => ({ ...prev, [u]: s ? new MediaStream(s.getTracks()) : null })),
      onState: (u, s) => setLinks((prev) => {
        if (s.channelOpen && !prev[u]?.channelOpen) setTimeout(() => handlers.current.onChannelOpen(u), 0);
        return { ...prev, [u]: s };
      }),
      onMessage: (u, m) => handlers.current.onMessage(u, m),
      onFile: (u, r) => handlers.current.onFile(u, r),
      sendSignal: (msg: SignalMsg) => { void channelRef.current?.send({ type: "broadcast", event: "sig", payload: msg }); },
    }, search.get("relay") === "1");
    meshRef.current = mesh;
    (async () => {
      const ice = await fetch("/api/turn", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (ice?.iceServers) mesh.setIceServers(ice.iceServers);
      await sb.realtime.setAuth();
      if (cancelled) return;
      const ch = sb.channel(`room:${roomId}`, { config: { private: true, broadcast: { self: false }, presence: { key: mesh.sessionId } } });
      channelRef.current = ch;
      ch.on("broadcast", { event: "sig" }, ({ payload }) => { void mesh.handleSignal(payload as SignalMsg).catch(() => undefined); })
        .on("broadcast", { event: "poke" }, () => { void refresh(); })
        .on("presence", { event: "sync" }, () => {
          const st = ch.presenceState<{ user_id: string }>();
          setOnline(new Set(Object.values(st).flat().map((p) => p.user_id).filter((u) => u !== userId)));
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "room_members", filter: `room_id=eq.${roomId}` }, () => { void refresh(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "capture_rounds", filter: `room_id=eq.${roomId}` }, () => { void refresh(); })
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${roomId}` }, () => { void refresh(); })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            setRt("live");
            void ch.track({ user_id: userId });
            mesh.hello();
            void refresh();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") setRt("error");
          else if (status === "CLOSED") setRt("connecting");
        });
    })();
    const onVisible = () => { if (document.visibilityState === "visible") mesh.hello(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      mesh.close();
      meshRef.current = null;
      if (channelRef.current) void sb.removeChannel(channelRef.current);
      channelRef.current = null;
      setStreams({});
      setLinks({});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSeat, roomId, userId]);

  // Keep the mesh's membership in sync with the database; say hello when someone new appears.
  const memberKey = members.map((m) => `${m.user_id}:${m.position}`).join(",");
  useEffect(() => {
    meshRef.current?.setMembers(members);
    meshRef.current?.hello();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKey]);
  const onlineKey = [...online].sort().join(",");
  useEffect(() => { if (online.size) meshRef.current?.hello(); }, [onlineKey, online.size]);

  // ---------------------------------------------------------------- clock offset
  const offsetRef = useRef(0);
  useEffect(() => {
    const t0 = Date.now();
    void rpc("server_now", {}).then(({ data }) => {
      const t1 = Date.now();
      if (typeof data === "string") offsetRef.current = Date.parse(data) - (t0 + t1) / 2;
    });
  }, []);

  // ---------------------------------------------------------------- adult consent (always exactly two people)
  const consents = useMemo(() => snap?.consents ?? [], [snap?.consents]);
  const consentCount = useCallback((purpose: string, scope: string) => new Set(consents.filter((c) => c.purpose === purpose && c.scope === scope).map((c) => c.user_id)).size, [consents]);
  const hasMine = useCallback((purpose: string, scope: string) => consents.some((c) => c.purpose === purpose && c.scope === scope && c.user_id === userId), [consents, userId]);
  const everyone = Math.max(2, members.length);
  const [stoppedSharing, setStoppedSharing] = useState(false);
  const liveAll = !isAdult || consentCount("live_media", "") >= everyone;
  const publishAllowed = !isAdult || (liveAll && !stoppedSharing);
  const openCount = others.filter((o) => links[o.user_id]?.channelOpen).length;

  useEffect(() => { meshRef.current?.setLocalTracks(camera.video, camera.audio); }, [camera.video, camera.audio, openCount]);
  useEffect(() => { meshRef.current?.setPublishAllowed(publishAllowed); }, [publishAllowed, openCount]);
  useEffect(() => {
    meshRef.current?.sendJson({ t: "cam", on: camera.status === "on" && publishAllowed, facing: camera.facing });
  }, [camera.status, camera.facing, publishAllowed, openCount]);

  const wasOpen = useRef(false);
  useEffect(() => {
    if (openCount > 0) { wasOpen.current = true; return; }
    if (wasOpen.current && isAdult) { void rpc("withdraw_all_consent", { p_room: roomId }).then(() => { poke(); void refresh(); }); }
  }, [openCount, isAdult, roomId, poke, refresh]);

  // ---------------------------------------------------------------- filters & effects
  const [myLive, setMyLive] = useState<Live | null>(null);
  const [sharedLive, setSharedLive] = useState<Live | null>(null);
  const [othersLive, setOthersLive] = useState<Record<string, Live>>({});
  const match = room?.match_filters ?? true;
  const effFilter = (m: Member | null): Live => {
    if (!room || !m) return { id: "original", strength: 100 };
    if (match) return sharedLive ?? { id: room.shared_filter_id, strength: room.shared_strength };
    if (m.user_id === userId) return myLive ?? { id: m.filter_id, strength: m.strength };
    return othersLive[m.user_id] ?? { id: m.filter_id, strength: m.strength };
  };
  const mine = effFilter(me);

  const setFilter = (id: string, strength: number, commit: boolean) => {
    if (match) setSharedLive({ id, strength }); else setMyLive({ id, strength });
    meshRef.current?.sendJson({ t: "filter-live", match, id, strength });
    if (!commit) return;
    const p = match ? rpc("update_room_settings", { p_room: roomId, p_patch: { shared_filter_id: id, shared_strength: strength } }) : rpc("set_my_filter", { p_room: roomId, p_filter: id, p_strength: strength });
    void p.then(({ error }) => { if (error) setError(friendlyError(error)); else { poke(); void refresh(); } });
  };
  const setMatch = (v: boolean) => {
    void rpc("update_room_settings", { p_room: roomId, p_patch: { match_filters: v, shared_filter_id: mine.id, shared_strength: mine.strength } })
      .then(({ error }) => { if (error) setError(friendlyError(error)); else { setSharedLive(null); poke(); void refresh(); } });
  };
  useEffect(() => {
    if (!room) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reconcile optimistic state with authority
    if (sharedLive && room.shared_filter_id === sharedLive.id && room.shared_strength === sharedLive.strength) setSharedLive(null);
    if (myLive && me && me.filter_id === myLive.id && me.strength === myLive.strength) setMyLive(null);
    const stale = Object.entries(othersLive).filter(([u, v]) => { const m = members.find((x) => x.user_id === u); return !m || (m.filter_id === v.id && m.strength === v.strength); });
    if (stale.length) setOthersLive((prev) => { const n = { ...prev }; stale.forEach(([u]) => delete n[u]); return n; });
  }, [room, me, members, sharedLive, myLive, othersLive]);

  const [fxLive, setFxLive] = useState<EffectsState | null>(null);
  const roomFx = useMemo(() => normalizeEffects(room?.effects), [room?.effects]);
  const fx = fxLive ?? roomFx;
  const fxRef = useRef(fx);
  useEffect(() => { fxRef.current = fx; }, [fx]);
  const fxSeed = useMemo(() => hashSeed(roomId), [roomId]);
  const changeFx = (next: EffectsState) => { setFxLive(next); meshRef.current?.sendJson({ t: "fx", fx: next }); };
  const commitFx = (next: EffectsState) => {
    void rpc("update_room_settings", { p_room: roomId, p_patch: { effects: next } }).then(({ error }) => { if (error) setError(friendlyError(error)); else { poke(); void refresh(); } });
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reconcile optimistic state with authority
    if (fxLive && JSON.stringify(fxLive) === JSON.stringify(roomFx)) setFxLive(null);
  }, [fxLive, roomFx]);

  const overlayRef = useRef<HTMLCanvasElement>(null);
  const anyFxOn = anyEffect(fx, false);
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
  const [localVideoEl, setLocalVideoEl] = useState<HTMLVideoElement | null>(null);
  const onLocalVideo = useCallback((v: HTMLVideoElement | null) => { localVideoRef.current = v; setLocalVideoEl(v); }, []);

  const facingRef = useRef(camera.facing);
  useEffect(() => { facingRef.current = camera.facing; }, [camera.facing]);
  // ---------------------------------------------------------------- face accessories (each person picks their own)
  const [myAcc, setMyAcc] = useState<string>("none");
  const myAccRef = useRef<string>("none");
  const myPose = useRef<FacePose | null>(null);
  const [faceStatus, setFaceStatus] = useState<"idle" | "loading" | "ready" | "error" | "noface">("idle");
  const othersAcc = useRef(new Map<string, { id: string; target: FacePose | null; shown: FacePose | null }>());
  useEffect(() => {
    const saved = localStorage.getItem("kl_accessory");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore a device-local preference
    if (isAccessorySet(saved)) setMyAcc(saved);
  }, []);
  useEffect(() => { myAccRef.current = myAcc; localStorage.setItem("kl_accessory", myAcc); }, [myAcc]);
  useEffect(() => {
    if (myAcc === "none" || !localVideoEl) { myPose.current = null; return; }
    let stop = false;
    let timer = 0;
    let lastSent = 0;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tracker lifecycle
    setFaceStatus("loading");
    loadFaceTracker().then((lm) => {
      if (stop) return;
      setFaceStatus("ready");
      const tick = () => {
        if (stop) return;
        try {
          const p = detectPose(lm, localVideoEl, facingRef.current === "user");
          myPose.current = p;
          setFaceStatus((s) => (p ? (s === "noface" ? "ready" : s) : "noface"));
          const now = performance.now();
          if (now - lastSent > 100) { lastSent = now; meshRef.current?.sendJson({ t: "acc", id: myAccRef.current, pose: p }); }
        } catch { /* a dropped frame is fine */ }
        timer = window.setTimeout(tick, 66);
      };
      tick();
    }).catch(() => { if (!stop) setFaceStatus("error"); });
    return () => { stop = true; clearTimeout(timer); meshRef.current?.sendJson({ t: "acc", id: "none", pose: null }); };
  }, [myAcc, localVideoEl]);
  const myShown = useRef<FacePose | null>(null);
  const myAccessory = useCallback(() => {
    myShown.current = lerpPose(myShown.current, myPose.current, 0.5);
    return { id: myAccRef.current, pose: myShown.current };
  }, []);
  const accessoryOf = useCallback((u: string) => () => {
    const a = othersAcc.current.get(u);
    if (!a || a.id === "none") return null;
    a.shown = lerpPose(a.shown, a.target, 0.35);
    return { id: a.id, pose: a.shown };
  }, []);

  const membersRef = useRef(members);
  useEffect(() => { membersRef.current = members; }, [members]);
  const roundsRef = useRef(new Map<string, Round>());
  const handledRounds = useRef(new Set<string>());
  const tiles = useRef(new Map<string, Map<number, CanvasImageSource>>());
  const mineSent = useRef(new Set<string>());
  const roundOk = useRef(new Map<string, Set<string>>()); // host: who built the group shot
  const pendingShots = useRef(new Map<string, HTMLCanvasElement>());
  const building = useRef(new Set<string>());
  const finishedRef = useRef(new Set<string>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const captureCancelled = useRef(false);
  const [strip, setStrip] = useState(() => emptyStrip<HTMLCanvasElement>());
  const { shots, people: shotPeople } = strip;
  const [retake, setRetake] = useState<Retake>(NO_RETAKE);
  const [countdownEnd, setCountdownEnd] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [flash, setFlash] = useState(false);
  const [promptIdx, setPromptIdx] = useState(0);
  const [guide, setGuide] = useState(true);
  useEffect(() => { setGuide(getPrefs().poseGuide); }, []); // eslint-disable-line react-hooks/set-state-in-effect -- per-device preference
  const lastBeep = useRef<number | null>(null);
  // Countdown beeps (device preference). Computed here so the hook runs before any early return.
  const beepLeft = countdownEnd ? Math.max(0, Math.ceil((countdownEnd - now) / 1000)) : null;
  useEffect(() => {
    if (beepLeft === null) { lastBeep.current = null; return; }
    if (beepLeft === lastBeep.current || beepLeft === 0) return;
    lastBeep.current = beepLeft;
    playSound(beepLeft === 1 ? "go" : "tick");
  }, [beepLeft]);
  const targetShots = room?.target_shots ?? 3;
  const prompts = isGroup || members.length > 2 ? PROMPTS_GROUP : PROMPTS_PAIR;

  useEffect(() => {
    if (countdownEnd === null) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [countdownEnd]);

  const roundPositions = (r: Round) => (Array.isArray(r.frozen.positions) && r.frozen.positions.length ? r.frozen.positions : membersRef.current.map((m) => m.position)).slice().sort((a, b) => a - b);
  const roundUsers = (r: Round) => roundPositions(r).map((p) => membersRef.current.find((m) => m.position === p)?.user_id).filter(Boolean) as string[];

  const maybeFinish = useCallback((roundId: string) => {
    const r = roundsRef.current.get(roundId);
    if (!isHost || !r || !pendingShots.current.has(roundId) || !mineSent.current.has(roundId) || finishedRef.current.has(roundId)) return;
    const ok = roundOk.current.get(roundId) ?? new Set();
    const needed = roundUsers(r).filter((u) => u !== userId);
    if (!needed.every((u) => ok.has(u))) return;
    finishedRef.current.add(roundId);
    void rpc("finish_capture", { p_round: roundId, p_status: "completed" }).then(() => { poke(); void refresh(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, poke, refresh, userId]);

  const tryBuild = useCallback(async (roundId: string) => {
    const r = roundsRef.current.get(roundId);
    const t = tiles.current.get(roundId);
    if (!r || !t || pendingShots.current.has(roundId) || building.current.has(roundId)) return;
    const positions = roundPositions(r);
    if (!positions.every((p) => t.has(p))) return;
    building.current.add(roundId);
    // Every tile belongs to the SAME round id, so attempts can never be mixed.
    const group = await buildGroup(positions.map((p) => t.get(p)!), normalizeEffects(r.frozen.effects), Number(r.frozen.seed) || 1, Date.parse(r.scheduled_at));
    pendingShots.current.set(roundId, group);
    building.current.delete(roundId);
    if (isHost) maybeFinish(roundId);
    else {
      const host = membersRef.current.find((m) => m.seat === "host");
      if (host) meshRef.current?.sendJsonTo(host.user_id, { t: "round-ok", round: roundId });
    }
    void refresh();
  }, [isHost, maybeFinish, refresh]);

  const storeTile = useCallback((roundId: string, pos: number, img: CanvasImageSource) => {
    const t = tiles.current.get(roundId) ?? new Map<number, CanvasImageSource>();
    t.set(pos, img);
    tiles.current.set(roundId, t);
    void tryBuild(roundId);
  }, [tryBuild]);

  const doCapture = useCallback(async (r: Round) => {
    setCountdownEnd(null);
    if (myPos === null) return;
    playSound("shutter"); vibrate(40);
    if (getPrefs().flash) { setFlash(true); setTimeout(() => setFlash(false), 250); }
    const v = localVideoRef.current;
    if (captureCancelled.current || !v || v.readyState < 2 || document.visibilityState !== "visible") {
      void rpc("finish_capture", { p_round: r.id, p_status: "failed" }).then(() => { poke(); void refresh(); });
      return;
    }
    const fr = r.frozen;
    const f = fr.match_filters ? { filter_id: fr.shared_filter_id, strength: fr.shared_strength } : fr.members?.[String(myPos)] ?? { filter_id: "original", strength: 100 };
    const tile = captureTile(v, facingRef.current === "user", f.filter_id, f.strength, (Number(fr.seed) || 1) + myPos * 7919);
    if (myAccRef.current !== "none") drawAccessory(tile.getContext("2d")!, myAccRef.current, myPose.current, tile.width, tile.height);
    try {
      const blob = await canvasToBlob(tile, "image/jpeg", 0.92);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      // Use the same decoded JPEG everyone else receives, so every device builds the same picture.
      storeTile(r.id, myPos, await createImageBitmap(blob).catch(() => tile));
      const targets = roundUsers(r).filter((u) => u !== userId);
      const results = await Promise.allSettled(targets.map((u) => meshRef.current!.sendFileTo(u, `frame:${r.id}:${myPos}`, bytes, "image/jpeg", { roundId: r.id, pos: myPos })));
      if (results.every((x) => x.status === "fulfilled")) { mineSent.current.add(r.id); maybeFinish(r.id); }
    } catch {
      // The deadline marks the round failed; the previous version of this shot is kept.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myPos, storeTile, maybeFinish, poke, refresh, userId]);

  useEffect(() => {
    if (!snap || myPos === null) return;
    for (const r of snap.rounds) {
      roundsRef.current.set(r.id, r);
      if (r.status === "scheduled" && !handledRounds.current.has(r.id)) {
        const fireAt = Date.parse(r.scheduled_at) - offsetRef.current;
        if (fireAt < Date.now() - 2500) continue;
        handledRounds.current.add(r.id);
        captureCancelled.current = false;
        setCountdownEnd(fireAt);
        setPromptIdx((i) => (i + 1) % prompts.length);
        timers.current.push(setTimeout(() => void doCapture(r), Math.max(0, fireAt - Date.now())));
        timers.current.push(setTimeout(() => {
          if (!pendingShots.current.has(r.id) || !mineSent.current.has(r.id)) {
            void rpc("finish_capture", { p_round: r.id, p_status: "failed" }).then(() => { poke(); void refresh(); });
          }
        }, Math.max(0, fireAt - Date.now()) + (isHost ? 20000 : 30000)));
      }
      // Commit a shot only once the database says everyone has it.
      if (r.status === "completed" && pendingShots.current.has(r.id)) {
        const shot = pendingShots.current.get(r.id)!;
        pendingShots.current.delete(r.id);
        const people = roundPositions(r).length;
        setStrip((prev) => commitShot(prev, people, r.shot_index, shot));
        setRetake((t) => (t.shot === r.shot_index ? { ...t, shot: null } : t));
      }
      if (r.status !== "scheduled" && r.status !== "completed") {
        pendingShots.current.delete(r.id);
        if (handledRounds.current.has(r.id)) setCountdownEnd(null);
      }
    }
  }, [snap, myPos, doCapture, isHost, poke, refresh, prompts.length]);

  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  const changedGroup = groupChanged(strip, members.length);
  const retakeTarget = changedGroup ? null : retake.shot;
  const nextShot = nextShotIndex(strip, targetShots, members.length, retake.shot);
  const doneCount = Array.from({ length: targetShots }, (_, i) => shots[i]).filter(Boolean).length;
  const allDone = nextShot === null;
  const activeRound = snap?.rounds.find((r) => r.status === "scheduled") ?? null;
  const lastRound = snap?.rounds[snap.rounds.length - 1] ?? null;

  // A retake belongs to the whole booth: everyone goes back to the cameras, or nobody can be ready for it.
  const askRetake = (shot: number | null) => {
    const next: Retake = { shot, rev: retake.rev + 1, author: myPos ?? 0 };
    setRetake(next);
    meshRef.current?.sendJson({ t: "retake", ...next });
  };
  useEffect(() => {
    if (retakeTarget !== null) window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }, [retakeTarget, reduced]);
  // After a cancelled retake, don't stay "ready" for a photo nobody is taking.
  const staleReady = allDone && !activeRound && Boolean(me?.ready);
  useEffect(() => {
    if (staleReady) void rpc("set_ready", { p_room: roomId, p_ready: false }).then(() => { poke(); void refresh(); });
  }, [staleReady, roomId, poke, refresh]);

  // ---------------------------------------------------------------- editor sync
  const dateLabel = useMemo(() => new Date().toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }), []);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const editorRef = useRef(editor);
  useEffect(() => { editorRef.current = editor; }, [editor]);
  const [undoDepth, setUndoDepth] = useState(0);
  const history = useRef<EditorState[]>([]);
  const pushEditor = (st: EditorState) => { editorRef.current = st; setUndoDepth(history.current.length); setEditor(st); meshRef.current?.sendJson({ t: "editor", state: st }); };
  const changeEditor = (next: EditorState) => {
    const cur = editorRef.current;
    if (cur) history.current.push(cur);
    if (history.current.length > 50) history.current.shift();
    pushEditor({ ...next, rev: (cur?.rev ?? 0) + 1, author: myPos ?? 0 });
  };
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return;
    pushEditor({ ...prev, rev: (editorRef.current?.rev ?? 0) + 1, author: myPos ?? 0 });
  };
  // Someone leaving never clears a normal strip. In adult private mode it does: photos need both people's agreement.
  const lastCount = useRef(members.length);
  useEffect(() => {
    if (isAdult && members.length && lastCount.current && members.length !== lastCount.current) {
      setStrip((prev) => (prev.shots.some(Boolean) ? emptyStrip(prev.epoch + 1) : prev));
    }
    lastCount.current = members.length;
  }, [members.length, isAdult]);

  const [frontCanvas, setFrontCanvas] = useState<HTMLCanvasElement | null>(null);
  const aspect = shotAspect(shotPeople);

  // ---------------------------------------------------------------- notes & reveal (everyone)
  const [draft, setDraft] = useState("");
  const [myNote, setMyNote] = useState<NoteStatus>("none");
  const [noteStatus, setNoteStatus] = useState<Record<string, NoteStatus>>({});
  const [myAgree, setMyAgree] = useState(false);
  const [agrees, setAgrees] = useState<Set<string>>(new Set());
  const [notesIn, setNotesIn] = useState<Record<string, string | null>>({});
  const [acks, setAcks] = useState<Set<string>>(new Set());
  const [showBack, setShowBack] = useState(true);
  const sealedText = useRef<string | null>(null);
  const [sealedNote, setSealedNote] = useState<string | null>(null);
  // Once everyone has turned the postcard over, the notes stay on it even if someone leaves.
  const [keptNotes, setKeptNotes] = useState<{ name: string; note: string | null }[] | null>(null);
  const seal = (t: string | null) => { sealedText.current = t; setSealedNote(t); };
  const noteSentTo = useRef(new Set<string>());
  const otherIds = useMemo(() => others.map((o) => o.user_id), [others]);
  const everyoneAgreed = myAgree && others.length > 0 && otherIds.every((u) => agrees.has(u));
  const justRevealed = others.length > 0 && otherIds.every((u) => u in notesIn) && otherIds.every((u) => acks.has(u));
  const revealed = justRevealed || keptNotes !== null;

  const sendStatus = (s: NoteStatus) => { setMyNote(s); meshRef.current?.sendJson({ t: "note-status", status: s }); };
  useEffect(() => {
    if (done(myNote)) return;
    const s: NoteStatus = draft.trim() ? "writing" : "none";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- broadcast only status, never the draft
    if (s !== myNote) sendStatus(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const trySendNotes = useCallback(() => {
    if (!everyoneAgreed) return;
    for (const u of otherIds) {
      if (noteSentTo.current.has(u)) continue;
      if (meshRef.current?.sendJsonTo(u, { t: "note", text: sealedText.current })) noteSentTo.current.add(u);
    }
  }, [everyoneAgreed, otherIds]);
  useEffect(() => { trySendNotes(); }, [trySendNotes, openCount]);

  const backNotes = useCallback((withText: boolean) => (withText && keptNotes) || members.map((m) => ({
    name: m.user_id === userId ? (snap?.names[userId] || "Me") : nameOf(m),
    note: withText ? (m.user_id === userId ? sealedNote : notesIn[m.user_id] ?? null) : "Sealed ♡",
  })), [members, userId, snap?.names, nameOf, notesIn, sealedNote, keptNotes]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- freeze the notes at the moment of the reveal
    if (justRevealed && !keptNotes) setKeptNotes(backNotes(true));
  }, [justRevealed, keptNotes, backNotes]);

  const backCanvas = useMemo(() => {
    if (!frontCanvas) return null;
    return renderBack(frontCanvas.width, frontCanvas.height, { dateLabel: editor?.date || dateLabel, notes: backNotes(revealed) });
  }, [frontCanvas, revealed, editor?.date, dateLabel, backNotes]);

  // ---------------------------------------------------------------- final copies (host renders once, sends to everyone)
  const [final, setFinal] = useState<FinalState | null>(null);
  const [finalBusy, setFinalBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const lastStrip = useRef(strip);
  useEffect(() => {
    const prev = lastStrip.current;
    lastStrip.current = strip;
    if (prev.epoch !== strip.epoch) {
      // A new strip: nothing from the old one carries over.
      editorRef.current = null; history.current = []; sealedText.current = null; noteSentTo.current.clear();
      setEditor(null); setUndoDepth(0); setFinal(null); setSaved(false); setRetake((t) => ({ ...t, shot: null }));
      setDraft(""); setSealedNote(null); setMyNote("none"); setNoteStatus({}); setMyAgree(false); setAgrees(new Set()); setNotesIn({}); setAcks(new Set()); setKeptNotes(null);
    } else if (prev !== strip && isHost && editorRef.current) {
      // A retaken photo makes a new version, so old copies (and adult-mode approvals) no longer count.
      const next = { ...editorRef.current, rev: editorRef.current.rev + 1, author: myPos ?? 0 };
      editorRef.current = next;
      setEditor(next);
      meshRef.current?.sendJson({ t: "editor", state: next });
    }
    if (allDone && !editorRef.current) setEditor(defaultEditor(targetShots, dateLabel));
  }, [strip, allDone, targetShots, dateLabel, isHost, myPos]);
  const exportScope = String(editor?.rev ?? 0);
  const exportApproved = !isAdult || consentCount("export", exportScope) >= everyone;

  const renderFiles = useCallback(async (ed: EditorState, layout: Layout) => {
    await ensureFonts();
    const front = renderFront(layout, ed, shots, aspect);
    const strip = new Uint8Array(await (await canvasToBlob(front)).arrayBuffer());
    if (!revealed) return { strip };
    const back = renderBack(front.width, front.height, { dateLabel: ed.date || dateLabel, notes: backNotes(true) });
    return { strip, postcard: new Uint8Array(await (await canvasToBlob(renderPostcardSpread(front, back))).arrayBuffer()) };
  }, [shots, aspect, revealed, dateLabel, backNotes]);

  const renderAndSend = useCallback(async (rev: number, onlyMe = false) => {
    const ed = editorRef.current;
    if (!ed || ed.rev !== rev || !room || !meshRef.current) return;
    if (isAdult && consentCount("export", String(rev)) < everyone) return;
    setFinalBusy(true);
    try {
      const { strip, postcard } = await renderFiles(ed, room.layout as Layout);
      const targets = onlyMe ? [] : others.map((o) => o.user_id);
      setSaved(false);
      setFinal({ rev, withPostcard: Boolean(postcard), strip, postcard, delivered: 0, total: targets.length });
      const results = await Promise.allSettled(targets.map(async (u) => {
        await meshRef.current!.sendFileTo(u, `final:${rev}:strip`, strip, "image/png", { rev, postcard: Boolean(postcard) });
        if (postcard) await meshRef.current!.sendFileTo(u, `final:${rev}:postcard`, postcard, "image/png", { rev });
      }));
      const ok = results.filter((r) => r.status === "fulfilled").length;
      setFinal((f) => (f && f.rev === rev ? { ...f, delivered: ok, error: ok < targets.length ? `${targets.length - ok} of ${targets.length} copies didn’t arrive. Your copy is ready — tap Send again to retry.` : undefined } : f));
    } catch {
      setFinal((f) => (f ? { ...f, error: "Something went wrong making the copies. Tap Send again to retry." } : f));
    } finally {
      setFinalBusy(false);
    }
  }, [room, isAdult, consentCount, everyone, others, renderFiles]);

  const requestFinal = () => {
    if (!editor) return;
    const host = members.find((m) => m.seat === "host");
    // Nobody to share with (they left or lost connection): make this person's copy right here.
    const onlyMe = !isAdult && (openCount === 0 || (!isHost && !links[host?.user_id ?? ""]?.channelOpen));
    if (isHost || onlyMe) void renderAndSend(editor.rev, onlyMe);
    else {
      setFinalBusy(true);
      if (host) meshRef.current?.sendJsonTo(host.user_id, { t: "final-request", rev: editor.rev });
      setTimeout(() => setFinalBusy(false), 20000);
    }
  };
  const downloadNow = async () => {
    if (!editor || !room) return;
    setFinalBusy(true);
    try {
      const f = await renderFiles(editor, room.layout as Layout);
      downloadBlob(new Blob([(f.postcard ?? f.strip) as BlobPart], { type: "image/png" }), f.postcard ? "klikilig-postcard.png" : "klikilig-strip.png");
      if (f.postcard) downloadBlob(new Blob([f.strip as BlobPart], { type: "image/png" }), "klikilig-strip.png");
    } finally { setFinalBusy(false); }
  };
  const startNewStrip = () => {
    if (!confirm("Start a new strip? This clears the current one for everyone in the booth. Make sure everyone has saved their copy first.")) return;
    meshRef.current?.sendJson({ t: "new-strip" });
    setStrip((prev) => emptyStrip(prev.epoch + 1));
  };

  // ---------------------------------------------------------------- peer messages
  useEffect(() => {
    handlers.current.onChannelOpen = (u) => {
      const m = meshRef.current;
      if (!m) return;
      if (myAccRef.current !== "none") m.sendJsonTo(u, { t: "acc", id: myAccRef.current, pose: myPose.current });
      m.sendJsonTo(u, { t: "cam", on: camera.status === "on" && publishAllowed, facing: camera.facing });
      m.sendJsonTo(u, { t: "note-status", status: myNote });
      if (myAgree) m.sendJsonTo(u, { t: "reveal-agree", agree: true });
      if (editorRef.current) m.sendJsonTo(u, { t: "editor", state: editorRef.current });
      if (fxLive) m.sendJsonTo(u, { t: "fx", fx: fxLive });
      if (retake.rev > 0) m.sendJsonTo(u, { t: "retake", ...retake });
    };
    handlers.current.onMessage = (u, m) => {
      switch (m.t) {
        case "cam": setCams((p) => ({ ...p, [u]: { on: Boolean(m.on), facing: String(m.facing ?? "user") } })); break;
        case "filter-live": {
          const v = { id: getFilter(String(m.id)).id, strength: Math.max(0, Math.min(100, Number(m.strength) || 0)) };
          if (m.match) setSharedLive(v); else setOthersLive((p) => ({ ...p, [u]: v }));
          break;
        }
        case "fx": setFxLive(normalizeEffects(m.fx)); break;
        case "retake": {
          const next = sanitizeRetake(m, targetShots);
          if (next) setRetake((cur) => mergeRetake(cur, next));
          break;
        }
        case "new-strip": if (members.find((x) => x.user_id === u)?.seat === "host") setStrip((prev) => emptyStrip(prev.epoch + 1)); break;
        case "acc": {
          const prev = othersAcc.current.get(u);
          othersAcc.current.set(u, { id: isAccessorySet(m.id) ? m.id : "none", target: sanitizePose(m.pose), shown: prev?.shown ?? null });
          break;
        }
        case "editor": {
          const st = sanitizeEditor(m.state);
          const cur = editorRef.current;
          if (!st) break;
          if (!cur || st.rev > cur.rev || (st.rev === cur.rev && st.author < cur.author)) { editorRef.current = st; setEditor(st); }
          break;
        }
        case "note-status": setNoteStatus((p) => ({ ...p, [u]: (NOTE_STATUSES as readonly string[]).includes(String(m.status)) ? (m.status as NoteStatus) : "none" })); break;
        case "reveal-agree": setAgrees((p) => { const n = new Set(p); if (m.agree) n.add(u); else n.delete(u); return n; }); break;
        case "note": {
          const text = typeof m.text === "string" ? clampGraphemes(m.text, NOTE_LIMIT) : null;
          setNotesIn((p) => ({ ...p, [u]: text }));
          meshRef.current?.sendJsonTo(u, { t: "note-ack" });
          break;
        }
        case "note-ack": setAcks((p) => new Set(p).add(u)); break;
        case "round-ok": {
          if (!isHost || typeof m.round !== "string") break;
          const s = roundOk.current.get(m.round) ?? new Set<string>();
          s.add(u);
          roundOk.current.set(m.round, s);
          maybeFinish(m.round);
          break;
        }
        case "final-request": if (isHost && typeof m.rev === "number") void renderAndSend(m.rev); break;
      }
    };
    handlers.current.onFile = (u, r) => {
      const parts = r.key.split(":");
      const sender = members.find((x) => x.user_id === u);
      if (parts[0] === "frame" && parts.length === 3 && sender && Number(parts[2]) === sender.position) {
        void createImageBitmap(new Blob([r.bytes as BlobPart], { type: r.mime })).then((bmp) => storeTile(parts[1], sender.position, bmp)).catch(() => undefined);
      } else if (parts[0] === "final" && !isHost && sender?.seat === "host") {
        const rev = Number(parts[1]);
        setFinalBusy(false);
        if (parts[2] === "strip") setSaved(false);
        setFinal((f) => {
          const base: FinalState = f && f.rev === rev ? f : { rev, withPostcard: Boolean(r.meta.postcard), delivered: 1, total: 1 };
          return parts[2] === "strip" ? { ...base, strip: r.bytes, withPostcard: Boolean(r.meta.postcard) || base.withPostcard } : { ...base, postcard: r.bytes };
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
    setStoppedSharing(true);
    captureCancelled.current = true;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setCountdownEnd(null);
    camera.stop();
    meshRef.current?.setPublishAllowed(false);
    void rpc("withdraw_all_consent", { p_room: roomId }).then(() => { poke(); void refresh(); });
  };
  const saveToStrips = async () => {
    if (!final?.strip || isAdult || !room) return;
    await stripsDb.save({ id: crypto.randomUUID(), title: room.title, createdAt: Date.now(), strip: new Blob([final.strip as BlobPart], { type: "image/png" }), postcard: final.postcard ? new Blob([final.postcard as BlobPart], { type: "image/png" }) : null });
    setSaved(true);
  };
  const [blockTarget, setBlockTarget] = useState<string>("");
  const [blockReason, setBlockReason] = useState("");

  // ---------------------------------------------------------------- render guards
  if (state.status === "loading") return <Centered><p role="status">Opening your booth…</p></Centered>;
  if (state.status === "missing") {
    return <Centered><h1 className="text-3xl">This booth isn’t available</h1><p className="mt-2 text-ink-soft">It may have ended, or you’re not one of its members.</p><Link className="btn btn-primary mt-6" href="/dashboard">Go to my dashboard</Link></Centered>;
  }
  if (state.status === "error" || !snap || !room) return <Centered><h1 className="text-3xl">We couldn’t load this booth</h1><button className="btn btn-primary mt-6" onClick={() => void refresh()}>Try again</button></Centered>;
  if (!me) return <Centered><h1 className="text-3xl">You’re no longer in this booth</h1><Link className="btn btn-primary mt-6" href="/dashboard">Go to my dashboard</Link></Centered>;
  if (room.status === "ended" || new Date(room.expires_at) <= new Date()) {
    const canMake = !isAdult && allDone && editor !== null;
    return <Centered><h1 className="text-3xl">This booth has ended</h1><p className="mt-2 text-ink-soft">{canMake || final?.strip ? "Your photos are still here. Download them before you close this page." : "Create a new room to take more photos."}</p>
      {canMake
        ? <button className="btn btn-secondary mt-4" disabled={finalBusy} onClick={() => void downloadNow()}>{finalBusy ? "Making your copy…" : revealed ? "Download strip and postcard" : "Download photo strip"}</button>
        : final?.strip && <button className="btn btn-secondary mt-4" onClick={() => downloadBlob(new Blob([final.strip as BlobPart], { type: "image/png" }), "klikilig-strip.png")}>Download photo strip</button>}
      <Link className="btn btn-primary mt-4" href="/dashboard">Go to my dashboard</Link></Centered>;
  }

  const myCamOn = camera.status === "on";
  const usable = (m: Member) => Boolean(cams[m.user_id]?.on) && ["connected", "completed"].includes(links[m.user_id]?.ice ?? "") && Boolean(streams[m.user_id]?.getVideoTracks().length);
  const allOpen = others.length > 0 && others.every((o) => links[o.user_id]?.channelOpen);
  const allCams = myCamOn && others.length > 0 && others.every(usable) && publishAllowed;
  const allReady = members.length >= 2 && members.every((m) => m.ready);
  const readyCount = members.filter((m) => m.ready).length;
  const captureConsentOk = !isAdult || (nextShot !== null && consentCount("capture", String(nextShot)) >= everyone);
  const canStart = isHost && allCams && allReady && allOpen && !activeRound && nextShot !== null && captureConsentOk;
  const phase: "waiting" | "connect" | "ready" | "shutter" | "edit" =
    allDone ? "edit" : others.length === 0 ? "waiting" : !allCams || !allOpen ? "connect" : allReady ? "shutter" : "ready";
  const secondsLeft = countdownEnd ? Math.max(0, Math.ceil((countdownEnd - now) / 1000)) : null;
  const full = members.length >= maxMembers;
  const statusOf = (m: Member) => !online.has(m.user_id) ? "Offline" : ["disconnected", "checking"].includes(links[m.user_id]?.ice ?? "") ? "Reconnecting…" : usable(m) ? (m.ready ? "Ready" : "Connected") : "Camera off";
  const headerStatus = others.length === 0
    ? (isGroup ? "Your booth is ready · Waiting for your group" : "Your booth is ready · Waiting for your partner")
    : isGroup || others.length > 1
      ? `${members.length} of ${maxMembers} here · ${readyCount} ready`
      : statusOf(others[0]);
  const waitingWho = isGroup ? "everyone" : "your partner";

  // Live grid: members in position order, then open seats (so the layout stays stable).
  const slots: (Member | null)[] = Array.from({ length: maxMembers }, (_, i) => members.find((m) => m.position === i) ?? null);
  const visible = phase === "edit" ? members : slots.filter((s, i) => s || i < Math.max(members.length + 1, 2));
  const rows = groupRows(visible.length);
  const rowsOfTiles: (Member | null)[][] = [];
  { let k = 0; for (const n of rows) { rowsOfTiles.push(visible.slice(k, k + n)); k += n; } }
  const perRow = Math.max(...rows);

  const tileFor = (m: Member | null, key: string) => {
    const badge = m?.ready ? <span className="rounded-full bg-cherry px-2 py-1 text-xs font-bold text-white">✓ Ready</span> : null;
    if (!m) {
      return (
        <CameraTile key={key} stream={null} mirror={false} filterId="original" strength={0} label="Open seat"
          placeholder={<><Envelope className="h-8 w-8" /><p className="text-sm">{isGroup ? "Room for one more" : "Waiting for your partner"}</p>
            {isHost && <button className="btn btn-primary !min-h-10 text-sm" onClick={() => setInviteOpen(true)}>Invite</button>}</>} />
      );
    }
    const f = effFilter(m);
    const label = `${nameOf(m)}${m.seat === "host" ? " · host" : ""}`;
    if (m.user_id === userId) {
      return (
        <CameraTile key={key} stream={myCamOn ? camera.stream : null} mirror={camera.facing === "user"} filterId={f.id} strength={f.strength} accessory={myAccessory}
          label={label} badge={badge} onVideo={onLocalVideo}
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
              <Camera className="h-8 w-8" />
              <button className="btn btn-primary !min-h-10 text-sm" onClick={() => void camera.start()} disabled={camera.status === "starting"}>
                {camera.status === "starting" ? "Starting…" : "Enable my camera"}
              </button>
              <p className="text-xs opacity-80">Voice starts muted.</p>
            </>
          )} />
      );
    }
    const st = statusOf(m);
    return (
      <CameraTile key={key} stream={usable(m) ? streams[m.user_id] ?? null : null} muted={false} mirror={cams[m.user_id]?.facing === "user"} filterId={f.id} strength={f.strength} accessory={accessoryOf(m.user_id)}
        label={label} badge={badge}
        placeholder={<>{avatarOf(m, 56)}<p className="text-sm">{st}</p>
          {st === "Camera off" && <p className="text-xs opacity-80">Their camera is off.</p>}
          {st === "Offline" && <p className="text-xs opacity-80">They’ll reconnect when they open the booth.</p>}</>} />
    );
  };

  const primary = (() => {
    if (phase === "waiting") return isHost ? <button className="btn btn-primary w-full text-lg" onClick={() => setInviteOpen(true)}>{isGroup ? "Invite your group" : "Invite your person"}</button> : <p className="text-center text-ink-soft">Waiting for the host…</p>;
    if (phase === "edit") return null;
    if (!myCamOn) return <button className="btn btn-primary w-full text-lg" onClick={() => void camera.start()} disabled={camera.status === "starting"}>{camera.status === "starting" ? "Starting camera…" : "Enable my camera"}</button>;
    if (phase === "connect") return <p className="text-center font-semibold text-ink-soft" role="status">{isAdult && !liveAll ? "Both of you need to agree to share cameras." : `Connecting cameras… (${others.filter(usable).length + 1} of ${members.length})`}</p>;
    if (activeRound) return <p className="text-center text-lg font-semibold" role="status">Smile! {secondsLeft ?? ""}</p>;
    if (isAdult && !captureConsentOk) {
      const mineOk = nextShot !== null && hasMine("capture", String(nextShot));
      return <button className="btn btn-primary w-full" onClick={() => void act("set_consent", { p_room: roomId, p_purpose: "capture", p_scope: String(nextShot), p_granted: !mineOk })}>
        {mineOk ? "Waiting for your partner to agree to this shot (tap to withdraw)" : `I agree to take photo ${(nextShot ?? 0) + 1}`}</button>;
    }
    if (phase === "ready" || !isHost) {
      const notReady = members.filter((m) => !m.ready && m.user_id !== userId).map((m) => nameOf(m));
      return (
        <div className="grid gap-2">
          <button className={`btn w-full text-lg ${me.ready ? "btn-secondary" : "btn-primary"}`} aria-pressed={me.ready} onClick={() => void act("set_ready", { p_room: roomId, p_ready: !me.ready })}>
            {me.ready ? "✓ I’m ready (tap to undo)" : "I’m ready"}
          </button>
          <p className="text-center text-sm text-ink-soft" role="status">
            {allReady ? (isHost ? "" : "Everyone’s ready — the host starts the countdown.") : notReady.length ? `Waiting for ${notReady.join(", ")}.` : `Waiting for ${waitingWho}.`}
          </p>
        </div>
      );
    }
    return (
      <div className="grid gap-2">
        <button className="btn btn-primary h-16 w-full text-xl" disabled={!canStart} onClick={() => void act("schedule_capture", { p_room: roomId, p_shot_index: nextShot })}>
          <Camera className="h-6 w-6" /> Start countdown {retakeTarget !== null ? `(retake photo ${retakeTarget + 1})` : ""}
        </button>
        <button className="btn-ghost rounded-full text-sm" onClick={() => void act("set_ready", { p_room: roomId, p_ready: false })}>I’m not ready</button>
      </div>
    );
  })();

  const othersDone = others.every((o) => done(noteStatus[o.user_id]));
  const noteLabel = (s: NoteStatus | undefined) => (s === "sealed" ? "Sealed" : s === "skipped" ? "Skipped" : s === "writing" ? "Writing…" : "Not started");

  return (
    <div className="min-h-dvh pb-32 lg:pb-8">
      <header className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:px-6">
        <Link href="/dashboard" className="flex items-center gap-2" aria-label="Back to dashboard"><StampMark size={32} /><span className="hidden font-serif text-xl sm:inline">Klikilig</span></Link>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate font-serif text-lg">{room.title}{isAdult && <span className="ml-2 rounded-full bg-burgundy px-2 py-0.5 align-middle font-sans text-xs text-cream">Private</span>}</p>
          <p className="text-xs text-ink-soft" role="status" aria-live="polite">
            {headerStatus}
            {rt === "error" && " · Live updates paused — retrying"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isHost && !full && others.length > 0 && <button className="btn btn-secondary !min-h-11 !px-3 text-sm" onClick={() => setInviteOpen(true)}>+ Invite</button>}
          <button className="btn btn-secondary !min-h-11 !px-3 text-sm" onClick={() => setMenuOpen(true)} aria-label="Room options">⋯</button>
        </div>
      </header>

      {error && <div className="mx-auto max-w-7xl px-3 sm:px-6"><Notice tone="error">{error}</Notice></div>}

      <main id="main" className="mx-auto grid max-w-7xl gap-5 px-3 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Cameras" className="min-w-0">
          {/* Positions are fixed: everyone sees the same order, and exports use it too. */}
          <div className="relative mx-auto overflow-hidden rounded-2xl border-4 border-ivory bg-blush shadow-xl sm:rounded-3xl lg:max-w-[var(--stage-max)]"
            style={{ "--stage-max": `calc((100dvh - 13rem) * ${(perRow * 3) / (rowsOfTiles.length * 4)})` } as React.CSSProperties}>
            {rowsOfTiles.map((row, ri) => (
              <div key={ri} className="flex justify-center">
                {row.map((m, i) => <div key={m?.user_id ?? `open-${ri}-${i}`} style={{ width: `${100 / perRow}%` }} className="border-ivory/70 [&:not(:last-child)]:border-r">{tileFor(m, m?.user_id ?? `open-${ri}-${i}`)}</div>)}
              </div>
            ))}
            {guide && phase !== "edit" && visible.length === 2 && (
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

          {retakeTarget !== null && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-cherry/40 bg-blush p-3 text-sm" role="status">
              <p><strong>Retaking photo {retakeTarget + 1}</strong>{retake.author !== myPos && ` · ${nameOf(members.find((m) => m.position === retake.author))} asked`}. The current one stays until the new one is done.</p>
              <button className="btn btn-secondary !min-h-11 !px-3 text-sm" disabled={!!activeRound} onClick={() => askRetake(null)}>Cancel retake</button>
            </div>
          )}
          {changedGroup && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-cherry/40 bg-blush p-3 text-sm" role="status">
              {phase === "edit"
                ? <p><strong>{members.length < shotPeople ? "Someone left, but your strip is safe." : "Someone new joined. Your strip is safe."}</strong> You can still decorate it and download it below.</p>
                : <p><strong>The group changed.</strong> {others.length === 0 ? "Your photos are kept here in case they come back." : "Your next photo starts a new strip with everyone who’s here now."}</p>}
              {phase === "edit" && isHost && others.length > 0 && <button className="btn btn-secondary !min-h-11 !px-3 text-sm" onClick={startNewStrip}>Start a new strip</button>}
            </div>
          )}
          {phase !== "edit" && (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                {myCamOn && camera.micAvailable && <button className="btn btn-secondary !min-h-11 !px-3" onClick={camera.toggleMic} aria-pressed={camera.micOn}>{camera.micOn ? <><Mic className="h-5 w-5" /> Mute</> : <><Mic off className="h-5 w-5" /> Unmute voice</>}</button>}
                {myCamOn && !camera.micAvailable && <span className="text-ink-soft">No microphone — video only</span>}
                {myCamOn && <button className="btn btn-secondary !min-h-11 !px-3" onClick={camera.switchCamera} aria-label="Switch camera"><Switch className="h-5 w-5" /> Switch</button>}
                {myCamOn && !isAdult && <button className="btn btn-ghost !min-h-11 rounded-full" onClick={camera.stop}>Turn camera off</button>}
                {visible.length === 2 && <label className="ml-auto flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-cherry" checked={guide} onChange={(e) => setGuide(e.target.checked)} />Pose guide</label>}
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
                      <option value="strip3">3-photo strip</option><option value="strip4">4-photo strip</option><option value="strip2">2-photo strip</option>
                      <option value="polaroid">Polaroid</option><option value="square">Grid of 4</option><option value="grid6">Grid of 6</option><option value="trio">Feature + 2</option>
                    </select>
                  </label>
                )}
              </div>
              {phase !== "waiting" && <p className="mt-2 text-center font-[family-name:var(--font-hand)] text-2xl text-cherry lg:hidden">{prompts[promptIdx % prompts.length]}</p>}
              {lastRound?.status === "failed" && !activeRound && <Notice tone="error">That shot didn’t come through (a device may have gone to the background or disconnected). Everyone tap Ready to try again — your earlier photos are safe.</Notice>}

              {isAdult && (
                <div className="mt-3 rounded-2xl border border-cherry/40 bg-blush p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {!hasMine("live_media", "") ? (
                      <button className="btn btn-primary !min-h-11" onClick={() => { setStoppedSharing(false); void act("set_consent", { p_room: roomId, p_purpose: "live_media", p_scope: "", p_granted: true }); }}>Share my camera with my partner</button>
                    ) : <span className="font-semibold">{liveAll ? "✓ Both agreed to share cameras" : "✓ You agreed · waiting for your partner"}</span>}
                    <button className="btn !min-h-11 bg-burgundy text-white" onClick={stopSharing}>■ Stop sharing</button>
                  </div>
                  <p className="mt-2 text-xs">Your partner can still take screenshots or record their screen.</p>
                </div>
              )}

              <div className="mt-4 rounded-3xl bg-ivory p-3 shadow-sm sm:p-4">
                <div role="tablist" aria-label="Photo style" className="mb-4 grid grid-cols-3 gap-1 rounded-full bg-white p-1 shadow-sm">
                  {([["filters", "Filters", "M12 3a9 9 0 1 0 0 18 4.5 4.5 0 0 1 0-9 4.5 4.5 0 0 0 0-9z"], ["effects", "3D Effects", "M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z"], ["face", "Ears & Hats", "M4 14c0-4.4 3.6-8 8-8s8 3.6 8 8M2 14h20M7 6 5 2M17 6l2-4"]] as const).map(([k, label, d]) => (
                    <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                      className={`flex min-h-10 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold transition ${tab === k ? "bg-burgundy text-cream shadow" : "text-ink hover:bg-blush"}`}>
                      <svg viewBox="0 0 24 24" className="hidden h-4 w-4 sm:block" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={d} /></svg>
                      <span className="truncate">{label}</span>
                    </button>
                  ))}
                </div>
                {tab === "filters" ? (
                  <FilterTray filterId={mine.id} strength={mine.strength} match={match} disabled={!!activeRound}
                    onFilter={(id) => setFilter(id, mine.strength, true)} onStrength={(v) => setFilter(mine.id, v, false)} onStrengthCommit={(v) => setFilter(mine.id, v, true)}
                    onMatch={setMatch} video={localVideoEl} mirror={camera.facing === "user"}
                    partnerFilterName={others.length === 1 ? getFilter(effFilter(others[0]).id).name : undefined} />
                ) : tab === "effects" ? (
                  <EffectsPanel fx={fx} disabled={!!activeRound} onChange={changeFx} onCommit={commitFx} />
                ) : (
                  <AccessoryTray value={myAcc} onChange={setMyAcc} status={myAcc === "none" ? "idle" : faceStatus} disabled={!!activeRound} />
                )}
              </div>
            </>
          )}

          {phase === "edit" && editor && (
            <section aria-labelledby="edit-title" className="mt-5 space-y-6">
              <h2 id="edit-title" className="text-3xl">Your strip</h2>
              <StripEditor layout={room.layout as Layout} aspect={aspect} editor={editor} shots={shots} onChange={changeEditor} onUndo={undo} canUndo={undoDepth > 0}
                onRetake={askRetake} canRetake={!changedGroup} onFront={setFrontCanvas} />

              <section aria-labelledby="notes-title" className="rounded-3xl bg-ivory p-4 sm:p-6">
                <h2 id="notes-title" className="text-3xl">Secret notes</h2>
                {!revealed && others.length === 0 ? <p className="mt-2 text-ink-soft">Notes are shared when everyone turns the postcard over, and nobody else is here now. You can still download your strip below.</p> : !revealed ? (
                  <>
                    <label htmlFor="note" className="mt-3 block font-[family-name:var(--font-hand)] text-2xl text-cherry">If you were here right now, I’d…</label>
                    <textarea id="note" rows={3} className="field mt-2 font-[family-name:var(--font-hand)] text-2xl" value={draft} disabled={done(myNote)}
                      onChange={(e) => setDraft(clampGraphemes(e.target.value, NOTE_LIMIT))} aria-describedby="note-count" />
                    <div className="mt-1 flex justify-between text-sm text-ink-soft">
                      <span id="note-count">{countGraphemes(draft)} / {NOTE_LIMIT}</span>
                      <span>Only you can see this until everyone turns it over.</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {done(myNote) ? (
                        !myAgree && <button className="btn btn-secondary" onClick={() => { seal(null); sendStatus(draft.trim() ? "writing" : "none"); }}>Edit my note</button>
                      ) : (
                        <>
                          <button className="btn btn-primary" disabled={!draft.trim()} onClick={() => { seal(draft.trim()); sendStatus("sealed"); }}><Envelope className="h-5 w-5" /> Seal my note</button>
                          <button className="btn btn-secondary" onClick={() => { seal(null); sendStatus("skipped"); }}>Skip</button>
                        </>
                      )}
                    </div>
                    <ul className="mt-3 grid gap-1 text-sm" role="status">
                      <li>You: <strong>{noteLabel(myNote)}</strong></li>
                      {others.map((o) => <li key={o.user_id} className="flex items-center gap-2">{avatarOf(o, 22)} {nameOf(o)}: <strong>{noteLabel(noteStatus[o.user_id])}</strong>{agrees.has(o.user_id) && " · ready to turn it over"}</li>)}
                    </ul>
                    {done(myNote) && othersDone && (
                      <div className="mt-4">
                        <button className="btn btn-primary w-full text-lg" disabled={myAgree || openCount < others.length}
                          onClick={() => { setMyAgree(true); meshRef.current?.sendJson({ t: "reveal-agree", agree: true }); }}>
                          {myAgree ? (everyoneAgreed ? "Turning it over…" : "Waiting for everyone to turn it over…") : "Turn it over"}
                        </button>
                      </div>
                    )}
                  </>
                ) : <p className="mt-2 text-ink-soft">You all turned it over ♡</p>}
                {frontCanvas && (
                  <div className="mt-4">
                    <PostcardFlip3D front={frontCanvas} back={backCanvas} flipped={revealed && showBack} hearts={revealed} tilt
                      className="mx-auto max-h-[70dvh] w-full max-w-xl"
                      description={revealed && showBack ? `Postcard back with everyone’s notes: ${backNotes(true).map((n) => `${n.name}: ${n.note ?? "kept secret"}`).join("; ")}.` : "Postcard front: your photo strip."} />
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
                    <button className="btn btn-primary mt-3 w-full" onClick={requestFinal} disabled={finalBusy || (isAdult && openCount === 0) || !exportApproved} aria-busy={finalBusy}>
                      {finalBusy ? "Making your copies…" : `Make ${others.length ? "our copies" : "my copy"}${revealed ? " (strip + postcard)" : ""}`}
                    </button>
                    {!revealed && others.length > 0 && <p className="mt-2 text-sm text-ink-soft">Tip: turn the postcard over first to include the back.</p>}
                  </>
                ) : (
                  <>
                    <p className="mt-2 font-semibold" role="status">
                      {final.total === 0 ? "✓ Your copy is ready." : isHost ? (final.delivered >= final.total ? `✓ Copies ready — identical files sent to all ${final.total + 1} of you.` : `Sending copies… ${final.delivered} of ${final.total}`) : "✓ Your copy is ready — the same file everyone gets."}
                    </p>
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

        <aside aria-label="Photo strip progress" className="space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto">
          {primary && (
            <div className="hidden rounded-3xl border-2 border-cherry/30 bg-ivory p-4 shadow-md lg:block">
              {phase !== "waiting" && phase !== "edit" && <p className="mb-3 text-center font-[family-name:var(--font-hand)] text-2xl leading-tight text-cherry">{prompts[promptIdx % prompts.length]}</p>}
              {primary}
            </div>
          )}
          <details className="rounded-3xl bg-blush p-4" open>
            <summary className="cursor-pointer list-none font-semibold">
              <span className="font-serif text-xl">Your strip</span> <span className="ml-2 text-sm text-ink-soft">{doneCount} of {targetShots} photos</span>
            </summary>
            <ol className="mt-3 grid gap-2">
              {Array.from({ length: targetShots }, (_, i) => (
                <li key={i} className={`relative overflow-hidden rounded-xl border-2 ${nextShot === i && phase !== "edit" ? "border-cherry" : "border-ivory"} bg-ivory`}>
                  {shots[i] ? <ShotPreview canvas={shots[i]!} /> : <div className="grid h-14 place-items-center text-sm text-ink-soft">{nextShot === i ? "Next photo" : `Photo ${i + 1}`}</div>}
                  {shots[i] && phase !== "edit" && !changedGroup && <button className="absolute bottom-1 right-1 rounded-full bg-ivory/90 px-3 py-1 text-xs font-semibold" disabled={!!activeRound} onClick={() => askRetake(i)}>Retake</button>}
                </li>
              ))}
            </ol>
          </details>
          <section aria-labelledby="people-title" className="rounded-3xl bg-ivory p-4">
            <h2 id="people-title" className="font-serif text-xl">In this booth <span className="text-sm text-ink-soft">{members.length}/{maxMembers}</span></h2>
            <ul className="mt-2 grid gap-1 text-sm">
              {members.map((m) => (
                <li key={m.user_id} className="flex items-center gap-2">
                  {avatarOf(m, 28)}
                  <span className="flex-1 truncate">{nameOf(m)}{m.seat === "host" && <span className="text-ink-soft"> · host</span>}</span>
                  <span className={`text-xs ${m.ready ? "font-semibold text-cherry" : "text-ink-soft"}`}>{m.user_id === userId ? (m.ready ? "Ready" : "You") : statusOf(m)}</span>
                </li>
              ))}
            </ul>
            {isHost && !full && <button className="btn btn-secondary mt-3 w-full !min-h-11" onClick={() => setInviteOpen(true)}>+ Invite {isGroup ? "more people" : "your person"}</button>}
          </section>
        </aside>
      </main>

      {primary && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-rose bg-cream/95 px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgba(67,24,32,.08)] backdrop-blur lg:hidden">
          <div className="mx-auto max-w-xl">{primary}</div>
        </div>
      )}

      <InviteSheet open={inviteOpen} onClose={() => setInviteOpen(false)} roomId={roomId} memberCount={members.length} maxMembers={maxMembers} expiresAt={room.expires_at} />

      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} title="Room options" labelledBy="menu-title">
        <p className="text-sm text-ink-soft">Expires {new Date(room.expires_at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}. {isHost ? "You’re the host." : "You’re a guest."}</p>
        <div className="mt-4 grid gap-2">
          {isHost && !isAdult && (
            <label className="flex items-center justify-between gap-2 rounded-2xl border border-rose p-3 text-sm font-semibold">Group size
              <select className="field !min-h-10 !w-auto !py-1" value={maxMembers} disabled={!!activeRound}
                onChange={(e) => void act("update_room_settings", { p_room: roomId, p_patch: { max_members: Number(e.target.value) } })}>
                {[2, 3, 4, 5].map((n) => <option key={n} value={n} disabled={n < members.length}>{n === 2 ? "2 people (couple)" : `Up to ${n} people`}</option>)}
              </select>
            </label>
          )}
          {isHost && !full && <button className="btn btn-secondary" onClick={() => { setMenuOpen(false); setInviteOpen(true); }}>Invite people</button>}
          <Link className="btn btn-secondary" href="/dashboard">Back to dashboard</Link>
          {isHost
            ? <button className="btn btn-secondary" onClick={async () => { if (confirm("End this room? Everyone will be disconnected. Anything not downloaded or saved will be gone.")) { if (await act("end_room", { p_room: roomId })) router.replace("/dashboard"); } }}>End room</button>
            : <button className="btn btn-secondary" onClick={async () => { if (confirm("Leave this room? Anything not downloaded or saved will be gone on this device.")) { if (await act("leave_room", { p_room: roomId })) router.replace("/dashboard"); } }}>Leave room</button>}
          {isHost && others.length > 0 && (
            <details className="rounded-2xl border border-rose p-3">
              <summary className="cursor-pointer font-semibold">Remove someone</summary>
              <ul className="mt-2 grid gap-2">
                {others.map((o) => (
                  <li key={o.user_id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-2">{avatarOf(o, 24)} {nameOf(o)}</span>
                    <button className="btn btn-secondary !min-h-10 !px-3 text-sm" onClick={async () => { if (confirm(`Remove ${nameOf(o)} from this booth? They can rejoin with the link unless you block them.`)) await act("remove_member", { p_room: roomId, p_user: o.user_id }); }}>Remove</button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {others.length > 0 && (
            <details className="rounded-2xl border border-rose p-3">
              <summary className="cursor-pointer font-semibold">Block or report someone</summary>
              <p className="mt-2 text-sm text-ink-soft">{isHost ? "They’ll be removed from this booth and can’t join your rooms again." : "You’ll leave this booth, and they can’t join rooms with you again."} No photos are attached to a report.</p>
              <label htmlFor="block-who" className="label mt-2">Who?</label>
              <select id="block-who" className="field" value={blockTarget} onChange={(e) => setBlockTarget(e.target.value)}>
                <option value="">Choose a person</option>
                {others.map((o) => <option key={o.user_id} value={o.user_id}>{nameOf(o)}</option>)}
              </select>
              <label htmlFor="reason" className="label mt-2">What happened? (optional)</label>
              <textarea id="reason" className="field" maxLength={500} value={blockReason} onChange={(e) => setBlockReason(e.target.value)} />
              <button className="btn btn-primary mt-2 w-full" disabled={!blockTarget} onClick={async () => {
                if (isAdult || !isHost) stopSharing();
                if (await act("block_member", { p_room: roomId, p_user: blockTarget, p_reason: blockReason || null }) && !isHost) router.replace("/dashboard");
                setBlockTarget(""); setBlockReason("");
              }}>Block{blockReason ? " and report" : ""}</button>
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
    c.width = 300; c.height = Math.round((300 * canvas.height) / canvas.width);
    c.getContext("2d")!.drawImage(canvas, 0, 0, c.width, c.height);
  }, [canvas]);
  return <canvas ref={ref} className="block h-auto w-full" role="img" aria-label="Captured group photo" />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <main id="main" className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center px-4 text-center">{children}</main>;
}
