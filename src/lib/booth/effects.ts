"use client";
/**
 * 3D effects drawn over the combined (host | guest) photo. Coordinates are relative
 * to the combined pair (0..1 on each axis) so phone and laptop agree. Three.js is
 * lazy-loaded; a Canvas 2D equivalent is used when WebGL is unavailable.
 */
import type * as THREE_NS from "three";
import { mulberry32 } from "@/lib/filters";

type Toggle = { on: boolean; include: boolean };

/** Particle effects (IG-style overlays), drawn the same way in 3D and in the 2D fallback. */
export const PARTICLE_FX = ["butterflies", "petals", "snow", "bubbles", "confetti", "glitter"] as const;
export type ParticleFx = (typeof PARTICLE_FX)[number];

export type EffectsState = {
  heart: { on: boolean; include: boolean; x: number; y: number; scale: number };
  floating: Toggle;
  starlight: Toggle;
} & Record<ParticleFx, Toggle>;

export const DEFAULT_EFFECTS: EffectsState = {
  heart: { on: false, include: false, x: 0.5, y: 0.55, scale: 0.42 },
  floating: { on: false, include: false },
  starlight: { on: false, include: false },
  ...(Object.fromEntries(PARTICLE_FX.map((k) => [k, { on: false, include: false }])) as Record<ParticleFx, Toggle>),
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
    ...(Object.fromEntries(PARTICLE_FX.map((k) => [k, { on: Boolean(r[k]?.on), include: Boolean(r[k]?.include) }])) as Record<ParticleFx, Toggle>),
  };
}

/** Scattered positions across the whole frame (for falling / rising particles). */
export function scatter(seed: number, count: number) {
  const rand = mulberry32(seed);
  return Array.from({ length: count }, () => ({ x: rand(), y: rand(), s: 0.5 + rand() * 0.8, phase: rand() * Math.PI * 2, speed: 0.6 + rand() * 0.8 }));
}

const wrap01 = (v: number) => ((v % 1) + 1) % 1;
const CONFETTI = ["#ff4d6d", "#ffd23d", "#33c4ff", "#7ee081", "#b98cff", "#ff9f43"];
const BUTTERFLY = ["#ff7aa8", "#9b7bff", "#ffb84d", "#5ec8ff"];

/** Where each particle effect is at time t (seconds), in frame-relative units (y down). */
export function particleState(kind: ParticleFx, seed: number, t: number) {
  switch (kind) {
    case "butterflies":
      return edgePositions(seed ^ 0x1b873593, 7, 0.16).map((p, i) => ({
        x: p.x + Math.sin(t * 0.5 + p.phase) * 0.02, y: p.y + Math.cos(t * 0.7 + p.phase) * 0.02,
        size: 0.08 * p.s, flap: Math.abs(Math.sin(t * 7 + p.phase)), rot: Math.sin(p.phase) * 0.5, color: BUTTERFLY[i % BUTTERFLY.length],
      }));
    case "petals":
      return scatter(seed ^ 0x2545f491, 22).map((p) => ({
        x: wrap01(p.x + Math.sin(t * 0.6 + p.phase) * 0.04 + t * 0.012), y: wrap01(p.y + t * 0.05 * p.speed),
        size: 0.022 * p.s, rot: t * 1.4 * p.speed + p.phase, flap: 0, color: "#ffb7c9",
      }));
    case "snow":
      return scatter(seed ^ 0x68e31da4, 40).map((p) => ({
        x: wrap01(p.x + Math.sin(t * 0.8 + p.phase) * 0.015), y: wrap01(p.y + t * 0.06 * p.speed),
        size: 0.008 * p.s, rot: 0, flap: 0, color: "#ffffff",
      }));
    case "bubbles":
      return edgePositions(seed ^ 0x3c6ef372, 14, 0.18).map((p) => ({
        x: p.x + Math.sin(t + p.phase) * 0.01, y: wrap01(p.y - t * 0.04 * (0.6 + p.s * 0.5)),
        size: 0.03 * p.s, rot: 0, flap: 0, color: "#bfe9ff",
      }));
    case "confetti":
      return scatter(seed ^ 0x7f4a7c15, 34).map((p, i) => ({
        x: wrap01(p.x + Math.sin(t * 1.1 + p.phase) * 0.02), y: wrap01(p.y + t * 0.09 * p.speed),
        size: 0.014 * p.s, rot: t * 4 * p.speed + p.phase, flap: Math.abs(Math.cos(t * 5 * p.speed + p.phase)), color: CONFETTI[i % CONFETTI.length],
      }));
    case "glitter":
      return scatter(seed ^ 0x6a09e667, 48).map((p) => ({
        x: p.x, y: p.y, size: 0.034 * p.s * Math.max(0, Math.sin(t * 2.5 * p.speed + p.phase)), rot: p.phase, flap: 0, color: "#fff6d6",
      }));
  }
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

  // Particle effects: one small mesh pool per effect.
  const circleGeo = new THREE.CircleGeometry(1, 20);
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const petalShape = new THREE.Shape();
  petalShape.moveTo(0, -1); petalShape.quadraticCurveTo(0.9, -0.2, 0.25, 0.9); petalShape.lineTo(0, 0.6); petalShape.lineTo(-0.25, 0.9); petalShape.quadraticCurveTo(-0.9, -0.2, 0, -1);
  const petalGeo = new THREE.ShapeGeometry(petalShape);
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0); wingShape.bezierCurveTo(0.5, 0.9, 1.1, 0.8, 0.9, 0.1); wingShape.bezierCurveTo(1.0, -0.5, 0.4, -0.7, 0, 0);
  const wingGeo = new THREE.ShapeGeometry(wingShape);
  const sparkShape = new THREE.Shape();
  for (let i = 0; i < 8; i++) { const r = i % 2 ? 0.22 : 1; const a = (i / 8) * Math.PI * 2; if (i === 0) sparkShape.moveTo(Math.cos(a) * r, Math.sin(a) * r); else sparkShape.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  const sparkGeo = new THREE.ShapeGeometry(sparkShape);
  disposables.push(circleGeo, planeGeo, petalGeo, wingGeo, sparkGeo);
  const matCache = new Map<string, THREE_NS.Material>();
  const flat = (color: string, opacity = 1) => {
    const k = color + opacity;
    if (!matCache.has(k)) { const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }); matCache.set(k, m); disposables.push(m); }
    return matCache.get(k)!;
  };
  const ringGeo = new THREE.RingGeometry(0.88, 1, 32);
  const shineGeo = new THREE.CircleGeometry(0.22, 12);
  disposables.push(ringGeo, shineGeo);
  const pools = new Map<ParticleFx, THREE_NS.Object3D[]>();
  const poolFor = (kind: ParticleFx, n: number) => {
    let pool = pools.get(kind);
    if (pool) return pool;
    const first = particleState(kind, seed, 0);
    pool = first.slice(0, n).map((q) => {
      let o: THREE_NS.Object3D;
      if (kind === "butterflies") {
        const g = new THREE.Group();
        const l = new THREE.Mesh(wingGeo, flat(q.color, 0.92)); const r = new THREE.Mesh(wingGeo, flat(q.color, 0.92));
        r.scale.x = -1; g.add(l, r);
        o = g;
      } else if (kind === "petals") o = new THREE.Mesh(petalGeo, flat(q.color, 0.9));
      else if (kind === "snow") o = new THREE.Mesh(circleGeo, flat(q.color, 0.9));
      else if (kind === "bubbles") {
        const g = new THREE.Group();
        const shine = new THREE.Mesh(shineGeo, flat("#ffffff", 0.85));
        shine.position.set(-0.38, 0.38, 0.01);
        g.add(new THREE.Mesh(circleGeo, flat("#dff4ff", 0.16)), new THREE.Mesh(ringGeo, flat("#ffffff", 0.7)), shine);
        o = g;
      }
      else if (kind === "confetti") o = new THREE.Mesh(planeGeo, flat(q.color, 0.95));
      else o = new THREE.Mesh(sparkGeo, flat(q.color, 0.95));
      scene.add(o);
      return o;
    });
    pools.set(kind, pool);
    return pool;
  };

  const update = (fx: EffectsState, tMs: number, onlyIncluded: boolean, reduced: boolean) => {
    {
      const tt = reduced ? 0 : tMs / 1000;
      for (const kind of PARTICLE_FX) {
        const on = fx[kind].on && (!onlyIncluded || fx[kind].include);
        if (!on && !pools.has(kind)) continue;
        const st = particleState(kind, seed, tt);
        const pool = poolFor(kind, st.length);
        pool.forEach((o, i) => {
          const q = st[i];
          o.visible = on && q.size > 0.0005;
          o.position.set(q.x * aspect, 1 - q.y, 1);
          if (kind === "butterflies") {
            o.scale.set(q.size, q.size, q.size);
            o.rotation.set(0, 0, q.rot);
            const [l, r] = (o as THREE_NS.Group).children;
            l.rotation.y = q.flap * 1.1; r.rotation.y = -q.flap * 1.1;
          } else if (kind === "confetti") {
            o.scale.set(q.size, q.size * 1.8 * Math.max(0.15, q.flap), 1);
            o.rotation.set(0, 0, q.rot);
          } else {
            o.scale.set(q.size, q.size, q.size);
            o.rotation.set(0, 0, q.rot);
          }
        });
      }
    }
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
  drawParticles2D(ctx, w, h, fx, seed, t, onlyIncluded);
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
  return v(fx.heart) || v(fx.floating) || v(fx.starlight) || PARTICLE_FX.some((k) => v(fx[k]));
}

function drawParticles2D(ctx: CanvasRenderingContext2D, w: number, h: number, fx: EffectsState, seed: number, t: number, onlyIncluded: boolean) {
  for (const kind of PARTICLE_FX) {
    if (!fx[kind].on || (onlyIncluded && !fx[kind].include)) continue;
    for (const q of particleState(kind, seed, t)) {
      const x = q.x * w, y = q.y * h, r = q.size * h;
      if (r <= 0.2) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-q.rot);
      ctx.fillStyle = q.color;
      if (kind === "butterflies") {
        const k = Math.max(0.15, Math.cos(q.flap * 1.1));
        for (const sgn of [-1, 1]) {
          ctx.beginPath(); ctx.ellipse(sgn * r * 0.5 * k, -r * 0.25, r * 0.55 * k, r * 0.45, 0, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(sgn * r * 0.35 * k, r * 0.3, r * 0.35 * k, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
        }
      } else if (kind === "petals") {
        ctx.globalAlpha = 0.9;
        ctx.beginPath(); ctx.ellipse(0, 0, r * 0.6, r, 0, 0, Math.PI * 2); ctx.fill();
      } else if (kind === "snow") {
        ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      } else if (kind === "bubbles") {
        ctx.globalAlpha = 0.5; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = Math.max(1, r * 0.08);
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 0.16; ctx.fill();
        ctx.globalAlpha = 0.85; ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(-r * 0.38, -r * 0.38, r * 0.22, 0, Math.PI * 2); ctx.fill();
      } else if (kind === "confetti") {
        const hh = r * 1.8 * Math.max(0.15, q.flap);
        ctx.fillRect(-r / 2, -hh / 2, r, hh);
      } else {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.22 : r; const a = (i / 8) * Math.PI * 2; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
  }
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
