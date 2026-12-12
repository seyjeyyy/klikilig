"use client";
/** Per-device preferences (localStorage). Nothing here is sent to the server. */
export type Prefs = {
  sounds: boolean; // countdown beeps + shutter click
  flash: boolean; // white screen flash when a photo is taken
  poseGuide: boolean; // heart pose guide on by default
  previewQuality: "high" | "saver"; // live preview resolution
  reduceMotion: boolean; // turn off site animations
  haptics: boolean; // vibrate on capture (phones)
};

export const DEFAULT_PREFS: Prefs = { sounds: true, flash: true, poseGuide: true, previewQuality: "high", reduceMotion: false, haptics: true };
const KEY = "kl_prefs";
const EVENT = "kl-prefs";

export function getPrefs(): Prefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>;
    const out = { ...DEFAULT_PREFS };
    for (const k of Object.keys(DEFAULT_PREFS) as (keyof Prefs)[]) {
      if (typeof raw[k] === typeof DEFAULT_PREFS[k]) (out as Record<string, unknown>)[k] = raw[k];
    }
    if (out.previewQuality !== "high" && out.previewQuality !== "saver") out.previewQuality = "high";
    return out;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function setPrefs(patch: Partial<Prefs>): Prefs {
  const next = { ...getPrefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
  applyReduceMotion(next.reduceMotion);
  return next;
}

export function resetPrefs() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
  applyReduceMotion(false);
}

export function onPrefs(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener("storage", cb); };
}

export function applyReduceMotion(on: boolean) {
  document.documentElement.classList.toggle("reduce-motion", on);
}

// ---- tiny WebAudio sounds (no files to download) ----
let audio: AudioContext | null = null;
export function playSound(kind: "tick" | "go" | "shutter") {
  if (typeof window === "undefined" || !getPrefs().sounds) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const t = audio.currentTime;
    const g = audio.createGain();
    g.connect(audio.destination);
    if (kind === "shutter") {
      const len = Math.floor(audio.sampleRate * 0.08);
      const buf = audio.createBuffer(1, len, audio.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
      const src = audio.createBufferSource();
      src.buffer = buf;
      g.gain.setValueAtTime(0.35, t);
      src.connect(g); src.start(t);
      return;
    }
    const o = audio.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(kind === "go" ? 1320 : 880, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === "go" ? 0.22 : 0.12));
    o.connect(g); o.start(t); o.stop(t + 0.25);
  } catch { /* audio not available */ }
}

export function vibrate(ms = 40) {
  if (getPrefs().haptics && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(ms);
}
