"use client";
/**
 * Final image composition. Every coordinate in the editor state is relative to the
 * composition (0..1), so both partners and every export size agree.
 */
import { applyFilter } from "@/lib/filters";
import { drawEffects2D, renderEffectsLayer, type EffectsState } from "./effects";

export type Layout = "strip3" | "strip4" | "polaroid" | "square";
export type FrameStyle = "cream" | "film" | "lace" | "gingham" | "floral";

export const HALF_W = 720;
export const HALF_H = 960; // each person's half is 3:4; a pair is 3:2
export const PAIR_W = HALF_W * 2;
export const PAIR_H = HALF_H;

export type Sticker = { id: string; emoji: string; x: number; y: number; size: number };
export type Doodle = { id: string; color: string; width: number; points: [number, number][] };
export type EditorState = {
  rev: number;
  author: "host" | "guest";
  frame: FrameStyle;
  names: string;
  date: string;
  caption: string;
  placeHost: string;
  placeGuest: string;
  order: number[]; // order of shot indices in the layout
  stickers: Sticker[];
  doodles: Doodle[];
};

export function defaultEditor(shots: number, dateLabel: string): EditorState {
  return {
    rev: 0, author: "host", frame: "cream", names: "", date: dateLabel, caption: "Closer, even from here.",
    placeHost: "", placeGuest: "", order: Array.from({ length: shots }, (_, i) => i), stickers: [], doodles: [],
  };
}

export type Rect = { x: number; y: number; w: number; h: number };
export type LayoutSpec = { width: number; height: number; cells: Rect[]; text: Rect };

/** Export dimensions for every layout (pixels). */
export function layoutSpec(layout: Layout): LayoutSpec {
  if (layout === "square") {
    const W = 1600, m = 64, gap = 28;
    const cw = (W - 2 * m - gap) / 2, ch = (cw * PAIR_H) / PAIR_W;
    const cells = [0, 1, 2, 3].map((i) => ({ x: m + (i % 2) * (cw + gap), y: m + Math.floor(i / 2) * (ch + gap), w: cw, h: ch }));
    const top = m + 2 * ch + gap;
    return { width: W, height: W, cells, text: { x: m, y: top + 24, w: W - 2 * m, h: W - top - 24 - m } };
  }
  if (layout === "polaroid") {
    const W = 1200, m = 60;
    const cw = W - 2 * m, ch = (cw * PAIR_H) / PAIR_W;
    return { width: W, height: 1240, cells: [{ x: m, y: m, w: cw, h: ch }], text: { x: m, y: m + ch + 30, w: cw, h: 1240 - (m + ch + 30) - 40 } };
  }
  const n = layout === "strip4" ? 4 : 3;
  const W = 1200, m = 60, gap = 30, footer = 320;
  const cw = W - 2 * m, ch = (cw * PAIR_H) / PAIR_W;
  const cells = Array.from({ length: n }, (_, i) => ({ x: m, y: m + i * (ch + gap), w: cw, h: ch }));
  const height = m + n * ch + (n - 1) * gap + footer;
  return { width: W, height, cells, text: { x: m, y: height - footer + 20, w: cw, h: footer - 60 } };
}

export function shotsForLayout(layout: Layout) {
  return layoutSpec(layout).cells.length;
}

/** next/font generates family names; read them from the CSS variables set on <html>. */
function cssFont(varName: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v ? `${v}, ${fallback}` : fallback;
}
const FONTS = {
  get serif() { return cssFont("--font-dm-serif", "Georgia, serif"); },
  get sans() { return cssFont("--font-dm-sans", "system-ui, sans-serif"); },
  get hand() { return cssFont("--font-caveat", '"Segoe Script", cursive'); },
};

/** Wait for the fonts used in exports. */
export async function ensureFonts() {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.allSettled([
    document.fonts.load(`48px ${FONTS.serif}`),
    document.fonts.load(`48px ${FONTS.sans}`),
    document.fonts.load(`48px ${FONTS.hand}`),
  ]);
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

/** Capture one filtered half (HALF_W×HALF_H) from the local camera. Filter applied exactly once here. */
export function captureHalf(video: HTMLVideoElement, mirror: boolean, filterId: string, strength: number, seed: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = HALF_W; c.height = HALF_H;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  drawCover(ctx, video, HALF_W, HALF_H, mirror);
  const img = ctx.getImageData(0, 0, HALF_W, HALF_H);
  const out = applyFilter({ width: img.width, height: img.height, data: img.data }, filterId, strength, seed);
  ctx.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);
  return c;
}

export function canvasToBlob(c: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("encode_failed"))), type, quality));
}

export async function blobToBitmap(b: Blob): Promise<ImageBitmap> {
  return createImageBitmap(b);
}

/** Build the combined pair: host always on the left, guest on the right; effects drawn once on top. */
export async function buildPair(host: CanvasImageSource, guest: CanvasImageSource, fx: EffectsState, seed: number, tMs: number): Promise<HTMLCanvasElement> {
  const c = document.createElement("canvas");
  c.width = PAIR_W; c.height = PAIR_H;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(host, 0, 0, HALF_W, HALF_H);
  ctx.drawImage(guest, HALF_W, 0, HALF_W, HALF_H);
  let layer: HTMLCanvasElement | null = null;
  try {
    layer = await renderEffectsLayer(PAIR_W, PAIR_H, fx, seed, tMs);
  } catch {
    const fallback = document.createElement("canvas");
    fallback.width = PAIR_W; fallback.height = PAIR_H;
    drawEffects2D(fallback.getContext("2d")!, PAIR_W, PAIR_H, fx, seed, tMs, true, true);
    layer = fallback;
  }
  if (layer) ctx.drawImage(layer, 0, 0);
  return c;
}

// ---------------------------------------------------------------------------
// Frames and decoration
// ---------------------------------------------------------------------------

const PALETTE = { cream: "#FFF8EF", ivory: "#FFFCF7", blush: "#FBE1DA", cherry: "#B31936", burgundy: "#431820", rose: "#DAB6AF" };

function drawFrameBackground(ctx: CanvasRenderingContext2D, W: number, H: number, frame: FrameStyle) {
  ctx.save();
  switch (frame) {
    case "film": {
      ctx.fillStyle = "#1d1416";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#f4e9dc";
      const hole = W * 0.018, step = hole * 2.6;
      for (let y = step / 2; y < H; y += step) {
        ctx.beginPath(); ctx.roundRect(W * 0.012, y, hole, hole * 1.3, 3); ctx.fill();
        ctx.beginPath(); ctx.roundRect(W - W * 0.012 - hole, y, hole, hole * 1.3, 3); ctx.fill();
      }
      break;
    }
    case "lace": {
      ctx.fillStyle = PALETTE.ivory;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = PALETTE.blush;
      const r = W * 0.02;
      for (let x = r; x < W; x += r * 2) {
        ctx.beginPath(); ctx.arc(x, 0, r, 0, Math.PI); ctx.fill();
        ctx.beginPath(); ctx.arc(x, H, r, Math.PI, 0); ctx.fill();
      }
      for (let y = r; y < H; y += r * 2) {
        ctx.beginPath(); ctx.arc(0, y, r, -Math.PI / 2, Math.PI / 2); ctx.fill();
        ctx.beginPath(); ctx.arc(W, y, r, Math.PI / 2, (3 * Math.PI) / 2); ctx.fill();
      }
      ctx.strokeStyle = PALETTE.rose; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
      ctx.strokeRect(r * 1.6, r * 1.6, W - r * 3.2, H - r * 3.2);
      break;
    }
    case "gingham": {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      const s = W / 24;
      ctx.fillStyle = "rgba(179,25,54,0.16)";
      for (let x = 0; x < W; x += s * 2) ctx.fillRect(x, 0, s, H);
      for (let y = 0; y < H; y += s * 2) ctx.fillRect(0, y, W, s);
      break;
    }
    case "floral": {
      ctx.fillStyle = PALETTE.ivory;
      ctx.fillRect(0, 0, W, H);
      const flower = (cx: number, cy: number, r: number, color: string) => {
        ctx.fillStyle = color;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, r * 0.75, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = "#f3c46b";
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2); ctx.fill();
      };
      const r = W * 0.012;
      let k = 0;
      for (let x = r * 3; x < W; x += r * 9) { flower(x, r * 2.5, r, k++ % 2 ? PALETTE.rose : PALETTE.blush); flower(x + r * 4, H - r * 2.5, r, k++ % 2 ? PALETTE.blush : PALETTE.rose); }
      for (let y = r * 9; y < H - r * 6; y += r * 9) { flower(r * 2.5, y, r, PALETTE.blush); flower(W - r * 2.5, y + r * 4, r, PALETTE.rose); }
      break;
    }
    default:
      ctx.fillStyle = PALETTE.cream;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = PALETTE.rose; ctx.lineWidth = 3;
      ctx.strokeRect(14, 14, W - 28, H - 28);
  }
  ctx.restore();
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

export type ShotImages = (CanvasImageSource | null)[];

/** Render the front (photo strip) at full export size. */
export function renderFront(layout: Layout, ed: EditorState, shots: ShotImages): HTMLCanvasElement {
  const spec = layoutSpec(layout);
  const c = document.createElement("canvas");
  c.width = spec.width; c.height = spec.height;
  const ctx = c.getContext("2d")!;
  const W = spec.width, H = spec.height;
  drawFrameBackground(ctx, W, H, ed.frame);
  const dark = ed.frame === "film";

  spec.cells.forEach((cell, i) => {
    const img = shots[ed.order[i] ?? i];
    ctx.save();
    ctx.beginPath(); ctx.roundRect(cell.x, cell.y, cell.w, cell.h, 10); ctx.clip();
    if (img) ctx.drawImage(img, cell.x, cell.y, cell.w, cell.h);
    else {
      ctx.fillStyle = dark ? "#3a2a2d" : PALETTE.blush;
      ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
      ctx.fillStyle = dark ? "#c9b5b0" : PALETTE.burgundy;
      ctx.font = `${Math.round(cell.h * 0.07)}px ${FONTS.sans}`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(`Photo ${i + 1}`, cell.x + cell.w / 2, cell.y + cell.h / 2);
    }
    ctx.restore();
  });

  // Footer text
  const t = spec.text;
  const ink = dark ? "#f4e9dc" : PALETTE.burgundy;
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  let y = t.y;
  if (ed.caption) {
    ctx.font = `${Math.round(W * 0.045)}px ${FONTS.serif}`;
    for (const line of wrapText(ctx, ed.caption, t.w).slice(0, 2)) { ctx.fillText(line, W / 2, y); y += W * 0.055; }
  }
  if (ed.names) {
    ctx.font = `${Math.round(W * 0.05)}px ${FONTS.hand}`;
    ctx.fillStyle = dark ? "#ffb3c1" : PALETTE.cherry;
    ctx.fillText(ed.names, W / 2, y + W * 0.005); y += W * 0.06;
  }
  ctx.fillStyle = ink;
  ctx.font = `${Math.round(W * 0.026)}px ${FONTS.sans}`;
  const places = [ed.placeHost, ed.placeGuest].filter(Boolean).join("  ♡  ");
  const meta = [ed.date, places].filter(Boolean).join("  ·  ");
  if (meta) ctx.fillText(meta, W / 2, y + W * 0.01);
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
    ctx.font = `${Math.round(s.size * W)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(s.emoji, s.x * W, s.y * H);
    ctx.restore();
  }
  return c;
}

export type BackInfo = { hostName: string; guestName: string; hostNote: string | null; guestNote: string | null; dateLabel: string };

/** Postcard back: both signed notes and a cherry-red date postmark. */
export function renderBack(width: number, height: number, info: BackInfo): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  const ctx = c.getContext("2d")!;
  const W = width, H = height, u = Math.min(W, H);
  ctx.fillStyle = PALETTE.ivory;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = PALETTE.rose; ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, W - 28, H - 28);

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
  ctx.fillText(info.dateLabel, px, py + pr * 0.12);
  for (let i = 0; i < 4; i++) {
    const yy = py - pr * 0.3 + i * pr * 0.2;
    ctx.beginPath();
    for (let x = 0; x < pr * 1.6; x += 4) ctx.lineTo(px - pr * 2.9 + x, yy + Math.sin(x / 9) * pr * 0.05);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = PALETTE.burgundy;
  ctx.textAlign = "left"; ctx.textBaseline = "top";
  ctx.font = `${Math.round(u * 0.06)}px ${FONTS.serif}`;
  ctx.fillText("Postcard", u * 0.08, u * 0.08);
  ctx.font = `${Math.round(u * 0.026)}px ${FONTS.sans}`;
  ctx.globalAlpha = 0.7;
  ctx.fillText("If you were here right now, I'd…", u * 0.08, u * 0.08 + u * 0.08);
  ctx.globalAlpha = 1;

  const top = u * 0.08 + u * 0.16 + pr;
  const block = (H - top - u * 0.1) / 2;
  const notes: [string, string | null][] = [[info.hostName, info.hostNote], [info.guestName, info.guestNote]];
  notes.forEach(([name, note], i) => {
    const y0 = top + i * block;
    ctx.strokeStyle = PALETTE.rose; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(u * 0.08, y0); ctx.lineTo(W - u * 0.08, y0); ctx.stroke();
    ctx.fillStyle = PALETTE.burgundy;
    const size = Math.round(Math.min(u * 0.055, W * 0.05));
    ctx.font = `${size}px ${FONTS.hand}`;
    const text = note ?? "(chose to keep this one a secret)";
    let y = y0 + u * 0.03;
    for (const line of wrapText(ctx, text, W - u * 0.16).slice(0, Math.max(2, Math.floor((block - size * 2.4) / (size * 1.15))))) {
      ctx.fillText(line, u * 0.08, y); y += size * 1.15;
    }
    ctx.fillStyle = PALETTE.cherry;
    ctx.font = `${Math.round(size * 0.9)}px ${FONTS.hand}`;
    ctx.textAlign = "right";
    ctx.fillText(`— ${name || (i === 0 ? "Host" : "Guest")}`, W - u * 0.08, y0 + block - size * 1.4);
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
  ctx.fillStyle = PALETTE.blush;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(front, gap, gap);
  ctx.drawImage(back, front.width + gap * 2, gap);
  return c;
}
