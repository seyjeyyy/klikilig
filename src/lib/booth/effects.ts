"use client";
/**
 * 3D effects drawn over the combined (host | guest) photo. Coordinates are relative
 * to the combined pair (0..1 on each axis) so phone and laptop agree. Three.js is
 * lazy-loaded; a Canvas 2D equivalent is used when WebGL is unavailable.
 */
import type * as THREE_NS from "three";
import { mulberry32 } from "@/lib/filters";

export type EffectsState = {
  heart: { on: boolean; include: boolean; x: number; y: number; scale: number };
  floating: { on: boolean; include: boolean };
  starlight: { on: boolean; include: boolean };
};

export const DEFAULT_EFFECTS: EffectsState = {
  heart: { on: false, include: false, x: 0.5, y: 0.55, scale: 0.42 },
  floating: { on: false, include: false },
  starlight: { on: false, include: false },
};

export function normalizeEffects(raw: unknown): EffectsState {
  const r = (raw ?? {}) as Partial<EffectsState>;
  const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return {
    heart: {
      on: Boolean(r.heart?.on), include: Boolean(r.heart?.include),
      x: num(r.heart?.x, 0.5, 0, 1), y: num(r.heart?.y, 0.55, 0, 1), scale: num(r.heart?.scale, 0.42, 0.15, 0.9),
    },
    floating: { on: Boolean(r.floating?.on), include: Boolean(r.floating?.include) },
    starlight: { on: Boolean(r.starlight?.on), include: Boolean(r.starlight?.include) },
  };
}

const CHERRY = 0xb31936;
const GOLD = 0xe8b84a;

/** Edge positions that keep the middle (faces and hands) clear. */
export function edgePositions(seed: number, count: number, margin = 0.14) {
  const rand = mulberry32(seed);
  const out: { x: number; y: number; s: number; phase: number }[] = [];
  for (let i = 0; i < count; i++) {
    const side = i % 4;
    const t = rand();
    const d = rand() * margin;
    const x = side === 0 ? d : side === 1 ? 1 - d : t;
    const y = side === 2 ? d : side === 3 ? 1 - d : t;
    out.push({ x, y, s: 0.5 + rand() * 0.6, phase: rand() * Math.PI * 2 });
  }
  return out;
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

let threePromise: Promise<typeof THREE_NS> | null = null;
export function loadThree() {
  threePromise ??= import("three");
  return threePromise;
}

function heartShape(THREE: typeof THREE_NS, size: number, hole: boolean) {
  const s = new THREE.Shape();
  const k = size;
  s.moveTo(0, -0.9 * k);
  s.bezierCurveTo(-0.2 * k, -0.7 * k, -1.0 * k, -0.25 * k, -1.0 * k, 0.25 * k);
  s.bezierCurveTo(-1.0 * k, 0.75 * k, -0.35 * k, 0.95 * k, 0, 0.5 * k);
  s.bezierCurveTo(0.35 * k, 0.95 * k, 1.0 * k, 0.75 * k, 1.0 * k, 0.25 * k);
  s.bezierCurveTo(1.0 * k, -0.25 * k, 0.2 * k, -0.7 * k, 0, -0.9 * k);
  if (hole) {
    const h = new THREE.Path();
    const q = k * 0.78;
    h.moveTo(0, -0.78 * q);
    h.bezierCurveTo(0.2 * q, -0.6 * q, 0.92 * q, -0.22 * q, 0.92 * q, 0.25 * q);
    h.bezierCurveTo(0.92 * q, 0.68 * q, 0.32 * q, 0.86 * q, 0, 0.45 * q);
    h.bezierCurveTo(-0.32 * q, 0.86 * q, -0.92 * q, 0.68 * q, -0.92 * q, 0.25 * q);
    h.bezierCurveTo(-0.92 * q, -0.22 * q, -0.2 * q, -0.6 * q, 0, -0.78 * q);
    s.holes.push(h);
  }
  return s;
}

function starShape(THREE: typeof THREE_NS, r: number) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.42;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

type Scene = {
  THREE: typeof THREE_NS;
  scene: THREE_NS.Scene;
  camera: THREE_NS.OrthographicCamera;
  update: (fx: EffectsState, tMs: number, onlyIncluded: boolean, reducedMotion: boolean) => void;
  dispose: () => void;
};

/** Builds a scene in pair-relative units: x ∈ [0, aspect], y ∈ [0, 1] (y up). */
function buildScene(THREE: typeof THREE_NS, aspect: number, seed: number): Scene {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, aspect, 1, 0, -10, 10);
  camera.position.z = 5;
  scene.add(new THREE.AmbientLight(0xffffff, 1.4));
  const dir = new THREE.DirectionalLight(0xffffff, 2.2);
  dir.position.set(-1, 2, 3);
  scene.add(dir);

  const disposables: { dispose: () => void }[] = [];
  const cherry = new THREE.MeshStandardMaterial({ color: CHERRY, roughness: 0.35, metalness: 0.1 });
  const blush = new THREE.MeshStandardMaterial({ color: 0xe8687f, roughness: 0.5, transparent: true, opacity: 0.9 });
  const gold = new THREE.MeshStandardMaterial({ color: GOLD, emissive: 0x8a5a00, emissiveIntensity: 0.4, roughness: 0.3, metalness: 0.6, transparent: true });
  disposables.push(cherry, blush, gold);

  const bigGeo = new THREE.ExtrudeGeometry(heartShape(THREE, 1, true), { depth: 0.18, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 4, curveSegments: 24 });
  bigGeo.center();
  const smallGeo = new THREE.ExtrudeGeometry(heartShape(THREE, 1, false), { depth: 0.25, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 3, curveSegments: 16 });
  smallGeo.center();
  const starGeo = new THREE.ExtrudeGeometry(starShape(THREE, 1), { depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2 });
  starGeo.center();
  disposables.push(bigGeo, smallGeo, starGeo);

  const heart = new THREE.Mesh(bigGeo, cherry);
  scene.add(heart);

  const floats = edgePositions(seed, 8).map((p) => {
    const m = new THREE.Mesh(smallGeo, blush);
    scene.add(m);
    return { m, p };
  });
  const stars = edgePositions(seed ^ 0x5bd1e995, 14, 0.1).map((p) => {
    const m = new THREE.Mesh(starGeo, gold);
    scene.add(m);
    return { m, p };
  });

  const update = (fx: EffectsState, tMs: number, onlyIncluded: boolean, reduced: boolean) => {
    const t = reduced ? 0 : tMs / 1000;
    const show = (e: { on: boolean; include: boolean }) => e.on && (!onlyIncluded || e.include);
    heart.visible = show(fx.heart);
    // heart.scale is the heart's height as a fraction of the pair height
    const hs = fx.heart.scale / 1.85;
    heart.scale.set(hs, hs, hs * 0.6);
    heart.position.set(fx.heart.x * aspect, 1 - fx.heart.y, 0);
    heart.rotation.set(0, reduced ? 0 : Math.sin(t * 0.8) * 0.12, 0);

    floats.forEach(({ m, p }) => {
      m.visible = show(fx.floating);
      const s = 0.045 * p.s;
      m.scale.set(s, s, s);
      m.position.set(p.x * aspect, 1 - p.y + Math.sin(t * 1.2 + p.phase) * 0.015, 0.5);
      m.rotation.set(0, Math.sin(t + p.phase) * 0.5, Math.sin(p.phase) * 0.3);
    });
    stars.forEach(({ m, p }) => {
      m.visible = show(fx.starlight);
      const tw = reduced ? 1 : 0.75 + 0.25 * Math.sin(t * 2.2 + p.phase);
      const s = 0.022 * p.s * tw;
      m.scale.set(s, s, s);
      m.position.set(p.x * aspect, 1 - p.y, 0.8);
      m.rotation.set(0, 0, p.phase + t * 0.3);
    });
  };

  return {
    THREE, scene, camera, update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      scene.clear();
    },
  };
}

/** Canvas 2D fallback drawing of the same effects. */
export function drawEffects2D(ctx: CanvasRenderingContext2D, w: number, h: number, fx: EffectsState, seed: number, tMs: number, onlyIncluded: boolean, reduced: boolean) {
  const t = reduced ? 0 : tMs / 1000;
  const show = (e: { on: boolean; include: boolean }) => e.on && (!onlyIncluded || e.include);
  const heartPath = (cx: number, cy: number, size: number) => {
    const p = new Path2D();
    const k = size / 2;
    p.moveTo(cx, cy + 0.9 * k);
    p.bezierCurveTo(cx - 0.2 * k, cy + 0.7 * k, cx - k, cy + 0.25 * k, cx - k, cy - 0.25 * k);
    p.bezierCurveTo(cx - k, cy - 0.75 * k, cx - 0.35 * k, cy - 0.95 * k, cx, cy - 0.5 * k);
    p.bezierCurveTo(cx + 0.35 * k, cy - 0.95 * k, cx + k, cy - 0.75 * k, cx + k, cy - 0.25 * k);
    p.bezierCurveTo(cx + k, cy + 0.25 * k, cx + 0.2 * k, cy + 0.7 * k, cx, cy + 0.9 * k);
    return p;
  };
  if (show(fx.heart)) {
    const size = fx.heart.scale * h;
    ctx.save();
    ctx.lineWidth = size * 0.11;
    ctx.strokeStyle = "#b31936";
    ctx.shadowColor = "rgba(67,24,32,0.35)";
    ctx.shadowBlur = size * 0.05;
    ctx.stroke(heartPath(fx.heart.x * w, fx.heart.y * h, size * 0.92));
    ctx.restore();
  }
  if (show(fx.floating)) {
    ctx.save();
    ctx.fillStyle = "rgba(232,104,127,0.92)";
    for (const p of edgePositions(seed, 8)) {
      ctx.fill(heartPath(p.x * w, p.y * h - Math.sin(t * 1.2 + p.phase) * 0.015 * h, 0.09 * p.s * h));
    }
    ctx.restore();
  }
  if (show(fx.starlight)) {
    ctx.save();
    ctx.fillStyle = "#e8b84a";
    for (const p of edgePositions(seed ^ 0x5bd1e995, 14, 0.1)) {
      const tw = reduced ? 1 : 0.75 + 0.25 * Math.sin(t * 2.2 + p.phase);
      const r = 0.022 * p.s * tw * h;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 === 0 ? r : r * 0.42;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2 + p.phase;
        ctx.lineTo(p.x * w + Math.cos(a) * rr, p.y * h + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

export function anyEffect(fx: EffectsState, onlyIncluded: boolean) {
  const v = (e: { on: boolean; include: boolean }) => e.on && (!onlyIncluded || e.include);
  return v(fx.heart) || v(fx.floating) || v(fx.starlight);
}

/** Render the included effects once (frozen settings, seed and timestamp) for a captured pair. */
export async function renderEffectsLayer(w: number, h: number, fx: EffectsState, seed: number, tMs: number): Promise<HTMLCanvasElement | null> {
  if (!anyEffect(fx, true)) return null;
  const out = document.createElement("canvas");
  out.width = w; out.height = h;
  const ctx = out.getContext("2d")!;
  if (!webglAvailable()) {
    drawEffects2D(ctx, w, h, fx, seed, tMs, true, true);
    return out;
  }
  const THREE = await loadThree();
  const glCanvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    renderer.setClearColor(0x000000, 0);
    const s = buildScene(THREE, w / h, seed);
    s.update(fx, tMs, true, true);
    renderer.render(s.scene, s.camera);
    ctx.drawImage(glCanvas, 0, 0);
    s.dispose();
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return out;
}

/** Live overlay on top of the two camera tiles. Returns a disposer. */
export async function startLiveEffects(
  canvas: HTMLCanvasElement,
  getState: () => { fx: EffectsState; seed: number },
  reducedMotion: boolean,
): Promise<() => void> {
  let raf = 0;
  let stopped = false;
  const mobile = typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches;
  const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2);

  if (!webglAvailable()) {
    const ctx = canvas.getContext("2d")!;
    const loop = (now: number) => {
      if (stopped) return;
      const w = canvas.clientWidth * dpr, h = canvas.clientHeight * dpr;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.clearRect(0, 0, w, h);
      const { fx, seed } = getState();
      drawEffects2D(ctx, w, h, fx, seed, now, false, reducedMotion);
      raf = reducedMotion ? window.setTimeout(() => requestAnimationFrame(loop), 250) as unknown as number : requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { stopped = true; cancelAnimationFrame(raf); clearTimeout(raf); };
  }

  const THREE = await loadThree();
  if (stopped) return () => {};
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);
  let current: Scene | null = null;
  let currentSeed = -1;
  let aspect = 0;
  const loop = (now: number) => {
    if (stopped) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) { raf = requestAnimationFrame(loop); return; }
    const { fx, seed } = getState();
    if (!current || seed !== currentSeed || Math.abs(aspect - w / h) > 0.01) {
      current?.dispose();
      current = buildScene(THREE, w / h, seed);
      currentSeed = seed;
      aspect = w / h;
    }
    renderer.setSize(w, h, false);
    current.update(fx, now, false, reducedMotion);
    renderer.render(current.scene, current.camera);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    current?.dispose();
    renderer.dispose();
  };
}
