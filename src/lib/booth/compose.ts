"use client";
/**
 * Final image composition. Every coordinate in the editor state is relative to the
 * composition (0..1), so every member and every export size agree.
 *
 * A "shot" is one group photo: every member's 3:4 tile arranged in rows
 * (2 → side by side, 3 → one row, 4 → 2×2, 5 → 3 + 2), effects drawn once on top.
 */
import { applyFilter } from "@/lib/filters";
import { drawEffects2D, renderEffectsLayer, type EffectsState } from "./effects";

export type Layout = "strip2" | "strip3" | "strip4" | "polaroid" | "square" | "grid6" | "trio";
export const LAYOUTS: { id: Layout; label: string; hint: string; shots: number }[] = [
  { id: "strip3", label: "3-photo strip", hint: "Classic", shots: 3 },
  { id: "strip4", label: "4-photo strip", hint: "One more pose", shots: 4 },
  { id: "strip2", label: "2-photo strip", hint: "Quick and cute", shots: 2 },
  { id: "polaroid", label: "Polaroid", hint: "One photo", shots: 1 },
  { id: "square", label: "Grid of 4", hint: "Four photos, 2×2", shots: 4 },
  { id: "grid6", label: "Grid of 6", hint: "Six photos, 2×3", shots: 6 },
  { id: "trio", label: "Feature + 2", hint: "One big, two small", shots: 3 },
];

export const FRAMES = [
  { id: "cream", label: "Cream" }, { id: "film", label: "Film" }, { id: "lace", label: "Lace" }, { id: "gingham", label: "Gingham" },
  { id: "floral", label: "Floral" }, { id: "kawaii", label: "Kawaii" }, { id: "polka", label: "Polka" }, { id: "starry", label: "Starry night" },
  { id: "sunset", label: "Sunset" }, { id: "sakura", label: "Sakura" }, { id: "clouds", label: "Cloud nine" }, { id: "neon", label: "Neon" },
  { id: "noir", label: "Noir" }, { id: "kraft", label: "Kraft paper" }, { id: "mint", label: "Mint" },
] as const;
export type FrameStyle = (typeof FRAMES)[number]["id"];

export const FONTS_LIST = [
  { id: "serif", label: "Classic" }, { id: "sans", label: "Clean" }, { id: "hand", label: "Handwritten" },
  { id: "script", label: "Script" }, { id: "display", label: "BOLD" }, { id: "round", label: "Rounded" }, { id: "mono", label: "Typewriter" },
] as const;
export type FontId = (typeof FONTS_LIST)[number]["id"];

export const TILE_W = 720;
export const TILE_H = 960; // each person's tile is 3:4

export type Sticker = { id: string; kind: "emoji" | "label"; text: string; x: number; y: number; size: number; rot: number; color?: string };
export type Doodle = { id: string; color: string; width: number; points: [number, number][] };
export type EditorState = {
  rev: number;
  author: number; // position of the member who made this revision
  frame: FrameStyle;
  font: FontId;
  textColor: string; // "" = theme default
  names: string;
  date: string;
  caption: string;
  place: string;
  order: number[]; // order of shot indices in the layout
  stickers: Sticker[];
  doodles: Doodle[];
};

export function defaultEditor(shots: number, dateLabel: string): EditorState {
  return {
    rev: 0, author: 0, frame: "cream", font: "serif", textColor: "", names: "", date: dateLabel, caption: "Closer, even from here.",
    place: "", order: Array.from({ length: shots }, (_, i) => i), stickers: [], doodles: [],
  };
}

/** Accept an editor state from another member only if it is well-formed. */
export function sanitizeEditor(raw: unknown): EditorState | null {
  const s = raw as Partial<EditorState> | null;
  if (!s || typeof s.rev !== "number" || typeof s.author !== "number" || !Array.isArray(s.order) || !Array.isArray(s.stickers) || !Array.isArray(s.doodles)) return null;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  return {
    rev: s.rev, author: s.author,
    frame: FRAMES.some((f) => f.id === s.frame) ? (s.frame as FrameStyle) : "cream",
    font: FONTS_LIST.some((f) => f.id === s.font) ? (s.font as FontId) : "serif",
    textColor: /^#[0-9a-fA-F]{6}$/.test(String(s.textColor)) ? String(s.textColor) : "",
    names: str(s.names, 60), date: str(s.date, 30), caption: str(s.caption, 60), place: str(s.place, 60),
    order: s.order.filter((n) => Number.isInteger(n) && n >= 0 && n < 6).slice(0, 6),
    stickers: s.stickers.slice(0, 40).filter((k) => k && typeof k.text === "string").map((k) => ({
      id: String(k.id), kind: k.kind === "label" ? "label" : "emoji", text: k.text.slice(0, 24),
      x: +k.x || 0, y: +k.y || 0, size: Math.min(0.4, Math.max(0.03, +k.size || 0.09)), rot: +k.rot || 0,
      color: typeof k.color === "string" && /^#[0-9a-fA-F]{6}$/.test(k.color) ? k.color : undefined,
    })),
    doodles: s.doodles.slice(0, 40).filter((d) => d && Array.isArray(d.points)).map((d) => ({
      id: String(d.id), color: /^#[0-9a-fA-F]{6}$/.test(String(d.color)) ? d.color : "#B31936",
      width: Math.min(0.03, Math.max(0.002, +d.width || 0.008)), points: d.points.slice(0, 400),
    })),
  };
}

// ---------------------------------------------------------------------------
// Group shot geometry
// ---------------------------------------------------------------------------

export type Rect = { x: number; y: number; w: number; h: number };

/** People per row for a group of n. */
export function groupRows(n: number): number[] {
  if (n <= 3) return [Math.max(1, n)];
  if (n === 4) return [2, 2];
  return [3, 2];
}

/** Pixel size of one group shot for n people. */
export function groupSize(n: number) {
  const rows = groupRows(n);
  return { width: Math.max(...rows) * TILE_W, height: rows.length * TILE_H };
}

/** Tile rectangles (in group-shot pixels), in position order. Short rows are centered. */
export function groupTiles(n: number): Rect[] {
  const rows = groupRows(n);
  const { width } = groupSize(n);
  const out: Rect[] = [];
  rows.forEach((count, r) => {
    const x0 = (width - count * TILE_W) / 2;
    for (let i = 0; i < count; i++) out.push({ x: x0 + i * TILE_W, y: r * TILE_H, w: TILE_W, h: TILE_H });
  });
  return out;
}

export const shotAspect = (n: number) => { const s = groupSize(n); return s.width / s.height; };

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

export type LayoutSpec = { width: number; height: number; cells: Rect[]; text: Rect };

/** Export dimensions for every layout (pixels), for shots of the given aspect ratio. */
export function layoutSpec(layout: Layout, aspect = 1.5): LayoutSpec {
  const footer = 340;
  const grid = (W: number, cols: number, rows: number, m: number, gap: number) => {
    const cw = (W - 2 * m - (cols - 1) * gap) / cols, ch = cw / aspect;
    const cells = Array.from({ length: cols * rows }, (_, i) => ({ x: m + (i % cols) * (cw + gap), y: m + Math.floor(i / cols) * (ch + gap), w: cw, h: ch }));
    const top = m + rows * ch + (rows - 1) * gap;
    return { width: W, height: top + footer, cells, text: { x: m, y: top + 30, w: W - 2 * m, h: footer - 70 } };
  };
  switch (layout) {
    case "square": return grid(1600, 2, 2, 64, 28);
    case "grid6": return grid(1500, 2, 3, 60, 26);
    case "polaroid": return grid(1200, 1, 1, 60, 0);
    case "trio": {
      const W = 1200, m = 60, gap = 26;
      const bw = W - 2 * m, bh = bw / aspect;
      const sw = (bw - gap) / 2, sh = sw / aspect;
      const cells = [{ x: m, y: m, w: bw, h: bh }, { x: m, y: m + bh + gap, w: sw, h: sh }, { x: m + sw + gap, y: m + bh + gap, w: sw, h: sh }];
      const top = m + bh + gap + sh;
      return { width: W, height: top + footer, cells, text: { x: m, y: top + 30, w: bw, h: footer - 70 } };
    }
    default: {
      const n = layout === "strip4" ? 4 : layout === "strip2" ? 2 : 3;
      return grid(aspect >= 1.3 ? 1200 : 900, 1, n, 60, 30);
    }
  }
}

export function shotsForLayout(layout: Layout) {
  return LAYOUTS.find((l) => l.id === layout)?.shots ?? 3;
}

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------

/** next/font generates family names; read them from the CSS variables set on <html>. */
function cssFont(varName: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v ? `${v}, ${fallback}` : fallback;
}
const FONT_VARS: Record<FontId, [string, string]> = {
  serif: ["--font-dm-serif", "Georgia, serif"],
  sans: ["--font-dm-sans", "system-ui, sans-serif"],
  hand: ["--font-caveat", '"Segoe Script", cursive'],
  script: ["--font-pacifico", "cursive"],
  display: ["--font-bebas", "Impact, sans-serif"],
  round: ["--font-fredoka", "system-ui, sans-serif"],
  mono: ["--font-space-mono", "ui-monospace, monospace"],
};
export function fontFamily(id: FontId) { const [v, f] = FONT_VARS[id] ?? FONT_VARS.serif; return cssFont(v, f); }
const FONTS = { get serif() { return fontFamily("serif"); }, get sans() { return fontFamily("sans"); }, get hand() { return fontFamily("hand"); } };
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

/** Wait for the fonts used in exports. */
export async function ensureFonts() {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.allSettled(FONTS_LIST.map((f) => document.fonts.load(`48px ${fontFamily(f.id)}`)));
  await document.fonts.ready;
}

// ---------------------------------------------------------------------------
// Camera frames
// ---------------------------------------------------------------------------

/** Draw a video/image covering w×h (center crop), optionally mirrored. Same math for preview and capture. */
export function drawCover(ctx: CanvasRenderingContext2D, src: CanvasImageSource & { videoWidth?: number; videoHeight?: number; width?: number | SVGAnimatedLength; height?: number | SVGAnimatedLength }, w: number, h: number, mirror: boolean) {
  const sw = (src.videoWidth as number) || (src.width as number) || w;
  const sh = (src.videoHeight as number) || (src.height as number) || h;
  const scale = Math.max(w / sw, h / sh);
  const cw = w / scale, ch = h / scale;
  const sx = (sw - cw) / 2, sy = (sh - ch) / 2;
  ctx.save();
  if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, sx, sy, cw, ch, 0, 0, w, h);
  ctx.restore();
}

/** Capture one filtered tile (TILE_W×TILE_H) from the local camera. Filter applied exactly once here. */
export function captureTile(video: HTMLVideoElement, mirror: boolean, filterId: string, strength: number, seed: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = TILE_W; c.height = TILE_H;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  drawCover(ctx, video, TILE_W, TILE_H, mirror);
  const img = ctx.getImageData(0, 0, TILE_W, TILE_H);
  const out = applyFilter({ width: img.width, height: img.height, data: img.data }, filterId, strength, seed);
  ctx.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);
  return c;
}

export function canvasToBlob(c: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("encode_failed"))), type, quality));
}

/** Build one group shot from tiles in position order; effects drawn once on top. */
export async function buildGroup(tiles: CanvasImageSource[], fx: EffectsState, seed: number, tMs: number): Promise<HTMLCanvasElement> {
  const n = tiles.length;
  const { width, height } = groupSize(n);
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = PALETTE.blush;
  ctx.fillRect(0, 0, width, height);
  groupTiles(n).forEach((r, i) => ctx.drawImage(tiles[i], r.x, r.y, r.w, r.h));
  let layer: HTMLCanvasElement | null = null;
  try {
    layer = await renderEffectsLayer(width, height, fx, seed, tMs);
  } catch {
    const fallback = document.createElement("canvas");
    fallback.width = width; fallback.height = height;
    drawEffects2D(fallback.getContext("2d")!, width, height, fx, seed, tMs, true, true);
    layer = fallback;
  }
  if (layer) ctx.drawImage(layer, 0, 0);
  return c;
}

// ---------------------------------------------------------------------------
// Themes (frames)
// ---------------------------------------------------------------------------

const PALETTE = { cream: "#FFF8EF", ivory: "#FFFCF7", blush: "#FBE1DA", cherry: "#B31936", burgundy: "#431820", rose: "#DAB6AF" };
type Theme = { ink: string; accent: string; empty: string; emptyInk: string };

function heartPath(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.3);
  ctx.bezierCurveTo(x, y, x - s * 0.5, y, x - s * 0.5, y + s * 0.3);
  ctx.bezierCurveTo(x - s * 0.5, y + s * 0.6, x, y + s * 0.8, x, y + s);
  ctx.bezierCurveTo(x, y + s * 0.8, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
  ctx.bezierCurveTo(x + s * 0.5, y, x, y, x, y + s * 0.3);
}
function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}
/** Deterministic pseudo-random sequence so every export of a theme is identical. */
function prng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function drawTheme(ctx: CanvasRenderingContext2D, W: number, H: number, frame: FrameStyle): Theme {
  const light: Theme = { ink: PALETTE.burgundy, accent: PALETTE.cherry, empty: PALETTE.blush, emptyInk: PALETTE.burgundy };
  const dark: Theme = { ink: "#f4e9dc", accent: "#ffb3c1", empty: "#3a2a2d", emptyInk: "#c9b5b0" };
  const r = prng(W * 31 + H);
  ctx.save();
  switch (frame) {
    case "film": {
      ctx.fillStyle = "#1d1416"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#f4e9dc";
      const hole = W * 0.018, step = hole * 2.6;
      for (let y = step / 2; y < H; y += step) {
        ctx.beginPath(); ctx.roundRect(W * 0.012, y, hole, hole * 1.3, 3); ctx.fill();
        ctx.beginPath(); ctx.roundRect(W - W * 0.012 - hole, y, hole, hole * 1.3, 3); ctx.fill();
      }
      ctx.restore(); return dark;
    }
    case "lace": {
      ctx.fillStyle = PALETTE.ivory; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = PALETTE.blush;
      const rr = W * 0.02;
      for (let x = rr; x < W; x += rr * 2) { ctx.beginPath(); ctx.arc(x, 0, rr, 0, Math.PI); ctx.fill(); ctx.beginPath(); ctx.arc(x, H, rr, Math.PI, 0); ctx.fill(); }
      for (let y = rr; y < H; y += rr * 2) { ctx.beginPath(); ctx.arc(0, y, rr, -Math.PI / 2, Math.PI / 2); ctx.fill(); ctx.beginPath(); ctx.arc(W, y, rr, Math.PI / 2, (3 * Math.PI) / 2); ctx.fill(); }
      ctx.strokeStyle = PALETTE.rose; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
      ctx.strokeRect(rr * 1.6, rr * 1.6, W - rr * 3.2, H - rr * 3.2);
      ctx.restore(); return light;
    }
    case "gingham": {
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
      const s = W / 24;
      ctx.fillStyle = "rgba(179,25,54,0.16)";
      for (let x = 0; x < W; x += s * 2) ctx.fillRect(x, 0, s, H);
      for (let y = 0; y < H; y += s * 2) ctx.fillRect(0, y, W, s);
      ctx.restore(); return light;
    }
    case "floral": {
      ctx.fillStyle = PALETTE.ivory; ctx.fillRect(0, 0, W, H);
      const flower = (cx: number, cy: number, rr: number, color: string) => {
        ctx.fillStyle = color;
        for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, rr * 0.75, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = "#f3c46b"; ctx.beginPath(); ctx.arc(cx, cy, rr * 0.55, 0, Math.PI * 2); ctx.fill();
      };
      const rr = W * 0.012;
      let k = 0;
      for (let x = rr * 3; x < W; x += rr * 9) { flower(x, rr * 2.5, rr, k++ % 2 ? PALETTE.rose : PALETTE.blush); flower(x + rr * 4, H - rr * 2.5, rr, k++ % 2 ? PALETTE.blush : PALETTE.rose); }
      for (let y = rr * 9; y < H - rr * 6; y += rr * 9) { flower(rr * 2.5, y, rr, PALETTE.blush); flower(W - rr * 2.5, y + rr * 4, rr, PALETTE.rose); }
      ctx.restore(); return light;
    }
    case "kawaii": {
      ctx.fillStyle = "#ffe4ef"; ctx.fillRect(0, 0, W, H);
      const s = W * 0.035;
      for (let i = 0; i < 70; i++) {
        const x = r() * W, y = r() * H;
        ctx.fillStyle = ["#ff9ec4", "#ffc8dd", "#bde0fe", "#fff0a8"][i % 4];
        if (i % 3 === 0) { heartPath(ctx, x, y, s * (0.5 + r() * 0.5)); ctx.fill(); }
        else if (i % 3 === 1) { star(ctx, x, y, s * 0.4); ctx.fill(); }
        else { ctx.beginPath(); ctx.arc(x, y, s * 0.18, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.restore(); return { ...light, ink: "#7a2e55", accent: "#e0457b" };
    }
    case "polka": {
      ctx.fillStyle = "#fff6e9"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "rgba(179,25,54,0.22)";
      const s = W / 14;
      for (let y = 0, row = 0; y < H + s; y += s, row++) for (let x = (row % 2) * (s / 2); x < W + s; x += s) { ctx.beginPath(); ctx.arc(x, y, s * 0.16, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore(); return light;
    }
    case "starry": {
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#0d1033"); g.addColorStop(1, "#2a1a4a");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = `rgba(255,${230 + Math.floor(r() * 25)},${200 + Math.floor(r() * 55)},${0.4 + r() * 0.6})`;
        if (i % 9 === 0) { star(ctx, r() * W, r() * H, W * 0.008 + r() * W * 0.006); ctx.fill(); }
        else { ctx.beginPath(); ctx.arc(r() * W, r() * H, 1 + r() * 2.5, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.restore(); return { ...dark, accent: "#ffd86b" };
    }
    case "sunset": {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#ffb36b"); g.addColorStop(0.5, "#ff7a8a"); g.addColorStop(1, "#7b4fa0");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.restore(); return { ink: "#fffaf3", accent: "#fff1a8", empty: "#ffd2c2", emptyInk: "#7b2f45" };
    }
    case "sakura": {
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#fff0f4"); g.addColorStop(1, "#ffd6e3");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const petal = (x: number, y: number, s: number, rot: number, color: string) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = color;
        ctx.beginPath(); ctx.moveTo(0, -s); ctx.bezierCurveTo(s * 0.9, -s * 0.6, s * 0.7, s * 0.6, 0, s);
        ctx.bezierCurveTo(-s * 0.7, s * 0.6, -s * 0.9, -s * 0.6, 0, -s); ctx.fill(); ctx.restore();
      };
      for (let i = 0; i < 90; i++) petal(r() * W, r() * H, W * (0.008 + r() * 0.012), r() * Math.PI * 2, ["#ffb7cb", "#ff9eb8", "#ffd1dd", "#f78fb0"][i % 4]);
      ctx.restore(); return { ...light, ink: "#7a2846", accent: "#e0457b" };
    }
    case "clouds": {
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#bfe3ff"); g.addColorStop(1, "#f3e8ff");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      for (let i = 0; i < 26; i++) {
        const x = r() * W, y = r() * H, s = W * (0.03 + r() * 0.04);
        ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.arc(x + s * 0.9, y + s * 0.15, s * 0.75, 0, Math.PI * 2); ctx.arc(x - s * 0.9, y + s * 0.2, s * 0.65, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore(); return { ...light, ink: "#3b4a7a", accent: "#7b61ff" };
    }
    case "neon": {
      ctx.fillStyle = "#0b0712"; ctx.fillRect(0, 0, W, H);
      ctx.shadowColor = "#ff2bd6"; ctx.shadowBlur = W * 0.02;
      ctx.strokeStyle = "#ff5ce1"; ctx.lineWidth = W * 0.006;
      ctx.strokeRect(W * 0.02, W * 0.02, W - W * 0.04, H - W * 0.04);
      ctx.shadowColor = "#38e8ff"; ctx.strokeStyle = "#6ff1ff"; ctx.lineWidth = W * 0.003;
      ctx.strokeRect(W * 0.032, W * 0.032, W - W * 0.064, H - W * 0.064);
      ctx.restore(); return { ink: "#f7f2ff", accent: "#6ff1ff", empty: "#241a33", emptyInk: "#b9a8d6" };
    }
    case "noir": {
      ctx.fillStyle = "#111111"; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "#e8e1d6"; ctx.lineWidth = 2; ctx.strokeRect(18, 18, W - 36, H - 36);
      ctx.restore(); return { ink: "#f1ece4", accent: "#d9c8a8", empty: "#2b2b2b", emptyInk: "#aaa" };
    }
    case "kraft": {
      ctx.fillStyle = "#c9a477"; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(${90 + r() * 40},${60 + r() * 30},30,${0.06 + r() * 0.08})`; ctx.fillRect(r() * W, r() * H, 2 + r() * 4, 1 + r() * 2); }
      ctx.strokeStyle = "#5b3a1e"; ctx.setLineDash([12, 10]); ctx.lineWidth = 3; ctx.strokeRect(22, 22, W - 44, H - 44);
      ctx.restore(); return { ink: "#3d2410", accent: "#8a1c1c", empty: "#e2c9a6", emptyInk: "#3d2410" };
    }
    case "mint": {
      ctx.fillStyle = "#dff5ea"; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "#7cc5a4"; ctx.lineWidth = 3; ctx.strokeRect(14, 14, W - 28, H - 28);
      ctx.fillStyle = "rgba(124,197,164,0.35)";
      for (let i = 0; i < 40; i++) { heartPath(ctx, r() * W, r() * H, W * 0.018); ctx.fill(); }
      ctx.restore(); return { ink: "#1f4d3a", accent: "#e0577a", empty: "#c3ead7", emptyInk: "#1f4d3a" };
    }
    default:
      ctx.fillStyle = PALETTE.cream; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = PALETTE.rose; ctx.lineWidth = 3; ctx.strokeRect(14, 14, W - 28, H - 28);
      ctx.restore(); return light;
  }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; } else line = test;
    }
    lines.push(line);
  }
  return lines;
}

/** A text sticker: rounded label with a white border. */
function drawLabel(ctx: CanvasRenderingContext2D, s: Sticker, W: number, H: number) {
  const size = Math.round(s.size * W * 0.42);
  ctx.font = `700 ${size}px ${fontFamily("round")}`;
  const tw = ctx.measureText(s.text).width;
  const pw = tw + size * 1.2, ph = size * 1.6;
  ctx.fillStyle = s.color ?? PALETTE.cherry;
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = Math.max(3, size * 0.14);
  ctx.beginPath(); ctx.roundRect(-pw / 2, -ph / 2, pw, ph, ph / 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(s.text, 0, size * 0.06);
  void H;
}

export type ShotImages = (CanvasImageSource | null)[];

/** Render the front (photo strip) at full export size. */
export function renderFront(layout: Layout, ed: EditorState, shots: ShotImages, aspect = 1.5): HTMLCanvasElement {
  const spec = layoutSpec(layout, aspect);
  const c = document.createElement("canvas");
  c.width = spec.width; c.height = spec.height;
  const ctx = c.getContext("2d")!;
  const W = spec.width, H = spec.height;
  const theme = drawTheme(ctx, W, H, ed.frame);

  spec.cells.forEach((cell, i) => {
    const img = shots[ed.order[i] ?? i];
    ctx.save();
    ctx.beginPath(); ctx.roundRect(cell.x, cell.y, cell.w, cell.h, 10); ctx.clip();
    if (img) ctx.drawImage(img, cell.x, cell.y, cell.w, cell.h);
    else {
      ctx.fillStyle = theme.empty; ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
      ctx.fillStyle = theme.emptyInk;
      ctx.font = `${Math.round(Math.min(cell.h, cell.w) * 0.08)}px ${FONTS.sans}`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(`Photo ${i + 1}`, cell.x + cell.w / 2, cell.y + cell.h / 2);
    }
    ctx.restore();
  });

  // Footer text
  const t = spec.text;
  const ink = ed.textColor || theme.ink;
  const font = fontFamily(ed.font);
  const scale = ed.font === "display" ? 1.25 : ed.font === "script" ? 0.85 : ed.font === "mono" ? 0.8 : 1;
  ctx.fillStyle = ink; ctx.textAlign = "center"; ctx.textBaseline = "top";
  let y = t.y;
  if (ed.caption) {
    ctx.font = `${Math.round(W * 0.045 * scale)}px ${font}`;
    for (const line of wrapText(ctx, ed.caption, t.w).slice(0, 2)) { ctx.fillText(line, W / 2, y); y += W * 0.058 * scale; }
  }
  if (ed.names) {
    ctx.font = `${Math.round(W * 0.05 * (ed.font === "serif" ? 1 : scale))}px ${ed.font === "serif" ? FONTS.hand : font}`;
    ctx.fillStyle = ed.textColor ? ink : theme.accent;
    ctx.fillText(ed.names, W / 2, y + W * 0.005, t.w); y += W * 0.064;
  }
  ctx.fillStyle = ink;
  ctx.font = `${Math.round(W * 0.026)}px ${FONTS.sans}`;
  const meta = [ed.date, ed.place].filter(Boolean).join("  ·  ");
  if (meta) ctx.fillText(meta, W / 2, y + W * 0.01, t.w);
  ctx.font = `600 ${Math.round(W * 0.018)}px ${FONTS.sans}`;
  ctx.globalAlpha = 0.6;
  ctx.fillText("KLIKILIG", W / 2, H - W * 0.045);
  ctx.globalAlpha = 1;

  // Doodles then stickers (relative coordinates)
  for (const d of ed.doodles) {
    if (d.points.length < 2) continue;
    ctx.save();
    ctx.strokeStyle = d.color; ctx.lineWidth = d.width * W; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath();
    d.points.forEach(([px, py], i) => (i ? ctx.lineTo(px * W, py * H) : ctx.moveTo(px * W, py * H)));
    ctx.stroke();
    ctx.restore();
  }
  for (const s of ed.stickers) {
    ctx.save();
    ctx.translate(s.x * W, s.y * H);
    ctx.rotate(s.rot);
    if (s.kind === "label") drawLabel(ctx, s, W, H);
    else {
      ctx.font = `${Math.round(s.size * W)}px ${EMOJI_FONT}`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(s.text, 0, 0);
    }
    ctx.restore();
  }
  return c;
}

export type BackNote = { name: string; note: string | null };

/** Postcard back: everyone's signed notes and a cherry-red date postmark. */
export function renderBack(width: number, height: number, info: { dateLabel: string; notes: BackNote[] }): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  const ctx = c.getContext("2d")!;
  const W = width, H = height, u = Math.min(W, H);
  ctx.fillStyle = PALETTE.ivory; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = PALETTE.rose; ctx.lineWidth = 3; ctx.strokeRect(14, 14, W - 28, H - 28);

  // Postmark
  const pr = u * 0.12, px = W - pr - u * 0.08, py = pr + u * 0.08;
  ctx.save();
  ctx.strokeStyle = PALETTE.cherry; ctx.fillStyle = PALETTE.cherry; ctx.lineWidth = u * 0.008;
  ctx.globalAlpha = 0.85;
  ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(px, py, pr * 0.78, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(pr * 0.2)}px ${FONTS.sans}`;
  ctx.fillText("KLIKILIG", px, py - pr * 0.3);
  ctx.font = `${Math.round(pr * 0.24)}px ${FONTS.serif}`;
  ctx.fillText(info.dateLabel, px, py + pr * 0.12, pr * 1.5);
  for (let i = 0; i < 4; i++) {
    const yy = py - pr * 0.3 + i * pr * 0.2;
    ctx.beginPath();
    for (let x = 0; x < pr * 1.6; x += 4) ctx.lineTo(px - pr * 2.9 + x, yy + Math.sin(x / 9) * pr * 0.05);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = PALETTE.burgundy; ctx.textAlign = "left"; ctx.textBaseline = "top";
  ctx.font = `${Math.round(u * 0.06)}px ${FONTS.serif}`;
  ctx.fillText("Postcard", u * 0.08, u * 0.08);
  ctx.font = `${Math.round(u * 0.026)}px ${FONTS.sans}`;
  ctx.globalAlpha = 0.7;
  ctx.fillText("If you were here right now, I'd…", u * 0.08, u * 0.08 + u * 0.08);
  ctx.globalAlpha = 1;

  const top = u * 0.08 + u * 0.16 + pr;
  const n = Math.max(1, info.notes.length);
  const block = (H - top - u * 0.1) / n;
  info.notes.forEach(({ name, note }, i) => {
    const y0 = top + i * block;
    ctx.strokeStyle = PALETTE.rose; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(u * 0.08, y0); ctx.lineTo(W - u * 0.08, y0); ctx.stroke();
    ctx.fillStyle = PALETTE.burgundy;
    const size = Math.round(Math.min(u * 0.055, W * 0.05, block * 0.26));
    ctx.font = `${size}px ${FONTS.hand}`;
    const text = note ?? "(chose to keep this one a secret)";
    let y = y0 + Math.min(u * 0.03, block * 0.1);
    for (const line of wrapText(ctx, text, W - u * 0.16).slice(0, Math.max(1, Math.floor((block - size * 2.4) / (size * 1.15))))) {
      ctx.fillText(line, u * 0.08, y); y += size * 1.15;
    }
    ctx.fillStyle = PALETTE.cherry;
    ctx.font = `${Math.round(size * 0.9)}px ${FONTS.hand}`;
    ctx.textAlign = "right";
    ctx.fillText(`— ${name || "Someone"}`, W - u * 0.08, y0 + block - size * 1.3);
    ctx.textAlign = "left";
  });
  return c;
}

/** Front and back side by side in one PNG. */
export function renderPostcardSpread(front: HTMLCanvasElement, back: HTMLCanvasElement): HTMLCanvasElement {
  const gap = 40;
  const c = document.createElement("canvas");
  c.width = front.width + back.width + gap * 3;
  c.height = Math.max(front.height, back.height) + gap * 2;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = PALETTE.blush; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(front, gap, gap);
  ctx.drawImage(back, front.width + gap * 2, gap);
  return c;
}
