/**
 * Klikilig photo filters. ONE definition per filter, used by thumbnails, live
 * preview, capture and export. Pure functions over RGBA pixel buffers so they
 * run identically in the browser and in unit tests.
 *
 * Geometry-dependent effects (pixel size, fisheye, vignette, leak) are expressed
 * relative to image size so a 360px preview and a 1200px export look the same.
 */

export type Pixels = { width: number; height: number; data: Uint8ClampedArray };

type RGB = [number, number, number];
type Op =
  | { t: "brightness"; v: number }
  | { t: "contrast"; v: number }
  | { t: "saturate"; v: number }
  | { t: "matrix"; m: number[] } // 3x4 row-major, offsets in 0..1
  | { t: "tint"; c: RGB; a: number }
  | { t: "lift"; v: number } // raise blacks (matte)
  | { t: "mono" }
  | { t: "split"; shadow: RGB; highlight: RGB; a: number }
  | { t: "duotone"; dark: RGB; light: RGB }
  | { t: "vignette"; v: number }
  | { t: "grain"; v: number }
  | { t: "bloom"; v: number; r: number }
  | { t: "pixelate"; cells: number }
  | { t: "fisheye"; v: number }
  | { t: "leak"; c: RGB; a: number; angle: number }
  | { t: "gradient"; top: RGB; bottom: RGB; a: number }
  | { t: "rgbshift"; v: number }
  | { t: "scanlines"; v: number; lines: number }
  | { t: "gamma"; v: number };

export type FilterCollection = "Original" | "Soft & romantic" | "Vintage film" | "Black & white" | "Color & mood" | "Creative effects" | "Pop & party" | "Seasons";

export type FilterDef = { id: string; name: string; collection: FilterCollection; ops: Op[] };

const hex = (h: string): RGB => {
  const n = parseInt(h.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export const FILTERS: FilterDef[] = [
  { id: "original", name: "Original", collection: "Original", ops: [] },

  // Soft & romantic
  { id: "rose", name: "Rose", collection: "Soft & romantic", ops: [{ t: "tint", c: hex("#ff8fab"), a: 0.2 }, { t: "brightness", v: 0.03 }, { t: "lift", v: 0.03 }] },
  { id: "peach", name: "Peach", collection: "Soft & romantic", ops: [{ t: "matrix", m: [1.06, 0, 0, 0.02, 0, 1.0, 0, 0.01, 0, 0, 0.9, 0] }, { t: "tint", c: hex("#ffb38a"), a: 0.2 }] },
  { id: "lavender", name: "Lavender", collection: "Soft & romantic", ops: [{ t: "saturate", v: 0.85 }, { t: "tint", c: hex("#b79cff"), a: 0.22 }, { t: "brightness", v: 0.02 }] },
  { id: "cream", name: "Cream", collection: "Soft & romantic", ops: [{ t: "contrast", v: 0.9 }, { t: "tint", c: hex("#fff0d2"), a: 0.28 }, { t: "lift", v: 0.05 }] },
  { id: "dreamy", name: "Dreamy", collection: "Soft & romantic", ops: [{ t: "bloom", v: 0.5, r: 0.025 }, { t: "brightness", v: 0.05 }, { t: "saturate", v: 0.92 }, { t: "lift", v: 0.04 }] },
  { id: "golden-hour", name: "Golden Hour", collection: "Soft & romantic", ops: [{ t: "matrix", m: [1.12, 0, 0, 0.02, 0, 1.02, 0, 0, 0, 0, 0.8, 0] }, { t: "tint", c: hex("#ffae42"), a: 0.15 }, { t: "vignette", v: 0.25 }] },

  // Vintage film
  { id: "film-90", name: "Film 90", collection: "Vintage film", ops: [{ t: "split", shadow: hex("#2f6b55"), highlight: hex("#ffe2b0"), a: 0.15 }, { t: "contrast", v: 1.08 }, { t: "saturate", v: 0.9 }, { t: "lift", v: 0.04 }, { t: "grain", v: 0.07 }] },
  { id: "disposable", name: "Disposable", collection: "Vintage film", ops: [{ t: "saturate", v: 1.25 }, { t: "contrast", v: 1.15 }, { t: "tint", c: hex("#ffe08a"), a: 0.1 }, { t: "vignette", v: 0.45 }, { t: "grain", v: 0.11 }] },
  { id: "polaroid", name: "Polaroid", collection: "Vintage film", ops: [{ t: "matrix", m: [1.438, -0.062, -0.062, 0, -0.122, 1.378, -0.122, 0, -0.016, -0.016, 1.483, 0] }, { t: "contrast", v: 0.85 }, { t: "lift", v: 0.07 }, { t: "tint", c: hex("#e6efcf"), a: 0.1 }, { t: "vignette", v: 0.2 }] },
  { id: "sepia", name: "Sepia", collection: "Vintage film", ops: [{ t: "matrix", m: [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0] }, { t: "contrast", v: 0.95 }] },
  { id: "faded", name: "Faded", collection: "Vintage film", ops: [{ t: "saturate", v: 0.65 }, { t: "contrast", v: 0.82 }, { t: "lift", v: 0.13 }] },
  { id: "cinema", name: "Cinema", collection: "Vintage film", ops: [{ t: "split", shadow: hex("#14706f"), highlight: hex("#ff9a4d"), a: 0.3 }, { t: "contrast", v: 1.12 }, { t: "saturate", v: 0.95 }] },

  // Black & white
  { id: "classic-mono", name: "Classic Mono", collection: "Black & white", ops: [{ t: "mono" }] },
  { id: "noir", name: "Noir", collection: "Black & white", ops: [{ t: "mono" }, { t: "contrast", v: 1.5 }, { t: "vignette", v: 0.55 }] },
  { id: "soft-gray", name: "Soft Gray", collection: "Black & white", ops: [{ t: "mono" }, { t: "contrast", v: 0.78 }, { t: "lift", v: 0.06 }] },
  { id: "silver", name: "Silver", collection: "Black & white", ops: [{ t: "mono" }, { t: "contrast", v: 1.1 }, { t: "brightness", v: 0.05 }, { t: "tint", c: hex("#d9e6f2"), a: 0.14 }] },
  { id: "matte", name: "Matte", collection: "Black & white", ops: [{ t: "mono" }, { t: "contrast", v: 0.9 }, { t: "lift", v: 0.2 }] },
  { id: "high-contrast", name: "High Contrast", collection: "Black & white", ops: [{ t: "mono" }, { t: "contrast", v: 2.0 }] },

  // Color & mood
  { id: "sakura", name: "Sakura", collection: "Color & mood", ops: [{ t: "split", shadow: hex("#7a3b5a"), highlight: hex("#ffc6dc"), a: 0.25 }, { t: "brightness", v: 0.04 }, { t: "tint", c: hex("#ffc0d9"), a: 0.12 }] },
  { id: "sunset", name: "Sunset", collection: "Color & mood", ops: [{ t: "saturate", v: 1.1 }, { t: "gradient", top: hex("#ff8a3d"), bottom: hex("#7b3fa0"), a: 0.28 }] },
  { id: "ocean", name: "Ocean", collection: "Color & mood", ops: [{ t: "matrix", m: [0.85, 0, 0, 0, 0, 1.03, 0, 0.01, 0, 0, 1.15, 0.03] }, { t: "tint", c: hex("#3ba7d1"), a: 0.12 }] },
  { id: "mint", name: "Mint", collection: "Color & mood", ops: [{ t: "saturate", v: 0.92 }, { t: "tint", c: hex("#a8f0cf"), a: 0.22 }, { t: "brightness", v: 0.02 }] },
  { id: "berry", name: "Berry", collection: "Color & mood", ops: [{ t: "saturate", v: 1.12 }, { t: "contrast", v: 1.06 }, { t: "tint", c: hex("#a0275a"), a: 0.2 }] },
  { id: "neon", name: "Neon", collection: "Color & mood", ops: [{ t: "saturate", v: 1.8 }, { t: "contrast", v: 1.2 }, { t: "split", shadow: hex("#3a00ff"), highlight: hex("#ff2bd6"), a: 0.22 }] },

  // Creative effects
  { id: "vhs", name: "VHS", collection: "Creative effects", ops: [{ t: "rgbshift", v: 0.008 }, { t: "saturate", v: 1.2 }, { t: "scanlines", v: 0.16, lines: 160 }, { t: "grain", v: 0.06 }] },
  { id: "grain", name: "Grain", collection: "Creative effects", ops: [{ t: "contrast", v: 1.05 }, { t: "grain", v: 0.26 }] },
  { id: "duotone", name: "Duotone", collection: "Creative effects", ops: [{ t: "duotone", dark: hex("#431820"), light: hex("#fbe1da") }] },
  { id: "pixel", name: "Pixel", collection: "Creative effects", ops: [{ t: "pixelate", cells: 28 }] },
  { id: "fisheye", name: "Fisheye", collection: "Creative effects", ops: [{ t: "fisheye", v: 0.55 }] },
  { id: "light-leak", name: "Light Leak", collection: "Creative effects", ops: [{ t: "leak", c: hex("#ff6a3d"), a: 0.6, angle: Math.PI / 4 }] },

  // Pop & party
  { id: "candy", name: "Candy", collection: "Pop & party", ops: [{ t: "saturate", v: 1.45 }, { t: "tint", c: hex("#ff6fb5"), a: 0.16 }, { t: "brightness", v: 0.05 }] },
  { id: "bubblegum", name: "Bubblegum", collection: "Pop & party", ops: [{ t: "duotone", dark: hex("#5b1a8f"), light: hex("#ffd1ec") }, { t: "brightness", v: 0.03 }] },
  { id: "y2k", name: "Y2K", collection: "Pop & party", ops: [{ t: "split", shadow: hex("#00b3ff"), highlight: hex("#ff9ce6"), a: 0.35 }, { t: "bloom", v: 0.4, r: 0.02 }, { t: "saturate", v: 1.2 }] },
  { id: "disco", name: "Disco", collection: "Pop & party", ops: [{ t: "rgbshift", v: 0.012 }, { t: "saturate", v: 1.5 }, { t: "leak", c: hex("#c04dff"), a: 0.35, angle: (3 * Math.PI) / 4 }] },
  { id: "comic", name: "Comic", collection: "Pop & party", ops: [{ t: "contrast", v: 1.7 }, { t: "saturate", v: 1.6 }, { t: "tint", c: hex("#ffe14d"), a: 0.08 }] },
  { id: "glow", name: "Glow", collection: "Pop & party", ops: [{ t: "bloom", v: 0.9, r: 0.04 }, { t: "brightness", v: 0.08 }, { t: "tint", c: hex("#fff3c4"), a: 0.12 }] },

  // Seasons
  { id: "pasko", name: "Pasko", collection: "Seasons", ops: [{ t: "split", shadow: hex("#1f6b3a"), highlight: hex("#ff5a5a"), a: 0.28 }, { t: "tint", c: hex("#ffd27a"), a: 0.08 }, { t: "vignette", v: 0.3 }] },
  { id: "tag-ulan", name: "Tag-ulan", collection: "Seasons", ops: [{ t: "saturate", v: 0.6 }, { t: "contrast", v: 0.9 }, { t: "tint", c: hex("#7aa6c2"), a: 0.25 }, { t: "gradient", top: hex("#5d6f7f"), bottom: hex("#b9c8d3"), a: 0.18 }] },
  { id: "autumn", name: "Autumn", collection: "Seasons", ops: [{ t: "matrix", m: [1.1, 0.05, 0, 0.02, 0, 0.95, 0, 0, 0, 0, 0.75, 0] }, { t: "tint", c: hex("#c8642a"), a: 0.22 }, { t: "saturate", v: 1.1 }] },
  { id: "winter", name: "Winter", collection: "Seasons", ops: [{ t: "saturate", v: 0.7 }, { t: "tint", c: hex("#cfe6ff"), a: 0.3 }, { t: "brightness", v: 0.06 }] },
  { id: "summer", name: "Summer", collection: "Seasons", ops: [{ t: "saturate", v: 1.3 }, { t: "brightness", v: 0.06 }, { t: "gradient", top: hex("#ffd23d"), bottom: hex("#33c4ff"), a: 0.22 }] },
  { id: "midnight", name: "Midnight", collection: "Seasons", ops: [{ t: "brightness", v: -0.08 }, { t: "tint", c: hex("#1b2a6b"), a: 0.32 }, { t: "contrast", v: 1.15 }, { t: "vignette", v: 0.5 }] },
];

export const FILTER_IDS = FILTERS.map((f) => f.id);
export const FILTER_BY_ID = new Map(FILTERS.map((f) => [f.id, f]));
export const COLLECTIONS: FilterCollection[] = ["Soft & romantic", "Vintage film", "Black & white", "Color & mood", "Creative effects", "Pop & party", "Seasons"];

export function getFilter(id: string): FilterDef {
  return FILTER_BY_ID.get(id) ?? FILTERS[0];
}

/** Deterministic PRNG so grain is identical for the same shot seed. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const LUMA = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Box blur on a float RGB buffer (3 passes ≈ gaussian). */
function blurRGB(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius));
  const a = new Float32Array(src);
  const b = new Float32Array(src.length);
  for (let pass = 0; pass < 2; pass++) {
    // horizontal
    for (let y = 0; y < h; y++) {
      for (let c = 0; c < 3; c++) {
        let acc = 0;
        const row = y * w;
        for (let x = -r; x <= r; x++) acc += a[(row + Math.min(w - 1, Math.max(0, x))) * 3 + c];
        for (let x = 0; x < w; x++) {
          b[(row + x) * 3 + c] = acc / (2 * r + 1);
          const add = Math.min(w - 1, x + r + 1);
          const sub = Math.max(0, x - r);
          acc += a[(row + add) * 3 + c] - a[(row + sub) * 3 + c];
        }
      }
    }
    // vertical
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        let acc = 0;
        for (let y = -r; y <= r; y++) acc += b[(Math.min(h - 1, Math.max(0, y)) * w + x) * 3 + c];
        for (let y = 0; y < h; y++) {
          a[(y * w + x) * 3 + c] = acc / (2 * r + 1);
          const add = Math.min(h - 1, y + r + 1);
          const sub = Math.max(0, y - r);
          acc += b[(add * w + x) * 3 + c] - b[(sub * w + x) * 3 + c];
        }
      }
    }
  }
  return a;
}

function sampleBilinear(src: Float32Array, w: number, h: number, x: number, y: number, out: number[]) {
  x = Math.min(w - 1, Math.max(0, x));
  y = Math.min(h - 1, Math.max(0, y));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  for (let c = 0; c < 3; c++) {
    const a = src[(y0 * w + x0) * 3 + c], b = src[(y0 * w + x1) * 3 + c];
    const d = src[(y1 * w + x0) * 3 + c], e = src[(y1 * w + x1) * 3 + c];
    out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
  }
}

function runOp(op: Op, buf: Float32Array, w: number, h: number, rand: () => number): Float32Array {
  const n = w * h;
  switch (op.t) {
    case "brightness":
      for (let i = 0; i < n * 3; i++) buf[i] = buf[i] + op.v;
      return buf;
    case "contrast":
      for (let i = 0; i < n * 3; i++) buf[i] = (buf[i] - 0.5) * op.v + 0.5;
      return buf;
    case "gamma":
      for (let i = 0; i < n * 3; i++) buf[i] = Math.pow(clamp01(buf[i]), op.v);
      return buf;
    case "saturate":
      for (let i = 0; i < n; i++) {
        const r = buf[i * 3], g = buf[i * 3 + 1], b = buf[i * 3 + 2];
        const l = LUMA(r, g, b);
        buf[i * 3] = l + (r - l) * op.v;
        buf[i * 3 + 1] = l + (g - l) * op.v;
        buf[i * 3 + 2] = l + (b - l) * op.v;
      }
      return buf;
    case "matrix": {
      const m = op.m;
      for (let i = 0; i < n; i++) {
        const r = buf[i * 3], g = buf[i * 3 + 1], b = buf[i * 3 + 2];
        buf[i * 3] = m[0] * r + m[1] * g + m[2] * b + m[3];
        buf[i * 3 + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
        buf[i * 3 + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
      }
      return buf;
    }
    case "tint":
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < 3; c++) {
          const v = clamp01(buf[i * 3 + c]);
          const k = op.c[c];
          // overlay blend keeps detail while shifting colour
          const overlay = v < 0.5 ? 2 * v * k : 1 - 2 * (1 - v) * (1 - k);
          buf[i * 3 + c] = v * (1 - op.a) + overlay * op.a;
        }
      }
      return buf;
    case "lift":
      for (let i = 0; i < n * 3; i++) buf[i] = op.v + buf[i] * (1 - op.v);
      return buf;
    case "mono":
      for (let i = 0; i < n; i++) {
        const l = LUMA(buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]);
        buf[i * 3] = buf[i * 3 + 1] = buf[i * 3 + 2] = l;
      }
      return buf;
    case "split":
      for (let i = 0; i < n; i++) {
        const l = clamp01(LUMA(buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]));
        for (let c = 0; c < 3; c++) {
          const target = op.shadow[c] * (1 - l) + op.highlight[c] * l;
          const v = buf[i * 3 + c];
          buf[i * 3 + c] = v + (target - 0.5) * op.a;
        }
      }
      return buf;
    case "duotone":
      for (let i = 0; i < n; i++) {
        const l = clamp01(LUMA(buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]));
        for (let c = 0; c < 3; c++) buf[i * 3 + c] = op.dark[c] * (1 - l) + op.light[c] * l;
      }
      return buf;
    case "vignette": {
      const cx = w / 2, cy = h / 2, maxd = Math.sqrt(cx * cx + cy * cy);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const d = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / maxd;
          const f = 1 - op.v * Math.pow(Math.max(0, d - 0.35) / 0.65, 1.6);
          const i = (y * w + x) * 3;
          buf[i] *= f; buf[i + 1] *= f; buf[i + 2] *= f;
        }
      }
      return buf;
    }
    case "grain":
      for (let i = 0; i < n; i++) {
        const g = (rand() - 0.5) * op.v * 2;
        buf[i * 3] += g; buf[i * 3 + 1] += g; buf[i * 3 + 2] += g;
      }
      return buf;
    case "bloom": {
      const blurred = blurRGB(buf, w, h, Math.max(w, h) * op.r);
      for (let i = 0; i < n * 3; i++) {
        const a = clamp01(buf[i]), b = clamp01(blurred[i]);
        const screen = 1 - (1 - a) * (1 - b);
        buf[i] = a * (1 - op.v) + screen * op.v;
      }
      return buf;
    }
    case "pixelate": {
      const cell = Math.max(2, Math.round(w / op.cells));
      const out = new Float32Array(buf.length);
      for (let by = 0; by < h; by += cell) {
        for (let bx = 0; bx < w; bx += cell) {
          let r = 0, g = 0, b = 0, count = 0;
          const ey = Math.min(h, by + cell), ex = Math.min(w, bx + cell);
          for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) {
            const i = (y * w + x) * 3; r += buf[i]; g += buf[i + 1]; b += buf[i + 2]; count++;
          }
          r /= count; g /= count; b /= count;
          for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) {
            const i = (y * w + x) * 3; out[i] = r; out[i + 1] = g; out[i + 2] = b;
          }
        }
      }
      return out;
    }
    case "fisheye": {
      const out = new Float32Array(buf.length);
      const cx = (w - 1) / 2, cy = (h - 1) / 2, rad = Math.min(cx, cy) * 1.15;
      const px = [0, 0, 0];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = (x - cx) / rad, dy = (y - cy) / rad;
          const r = Math.sqrt(dx * dx + dy * dy);
          let sx = x, sy = y;
          if (r < 1 && r > 0) {
            const nr = Math.pow(r, 1 + op.v) ; // barrel: centre magnified
            const k = nr / r;
            sx = cx + dx * k * rad; sy = cy + dy * k * rad;
          }
          sampleBilinear(buf, w, h, sx, sy, px);
          const i = (y * w + x) * 3; out[i] = px[0]; out[i + 1] = px[1]; out[i + 2] = px[2];
        }
      }
      return out;
    }
    case "leak": {
      const dx = Math.cos(op.angle), dy = Math.sin(op.angle);
      const span = Math.abs(dx) * w + Math.abs(dy) * h;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const t = clamp01(1 - (x * dx + y * dy) / span); // strongest at the origin corner
          const a = op.a * t * t;
          const i = (y * w + x) * 3;
          for (let c = 0; c < 3; c++) {
            const v = clamp01(buf[i + c]);
            buf[i + c] = 1 - (1 - v) * (1 - op.c[c] * a); // screen
          }
        }
      }
      return buf;
    }
    case "gradient":
      for (let y = 0; y < h; y++) {
        const t = y / Math.max(1, h - 1);
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 3;
          for (let c = 0; c < 3; c++) {
            const g = op.top[c] * (1 - t) + op.bottom[c] * t;
            const v = clamp01(buf[i + c]);
            const overlay = v < 0.5 ? 2 * v * g : 1 - 2 * (1 - v) * (1 - g);
            buf[i + c] = v * (1 - op.a) + overlay * op.a;
          }
        }
      }
      return buf;
    case "rgbshift": {
      const s = Math.max(1, Math.round(w * op.v));
      const out = new Float32Array(buf);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 3;
          out[i] = buf[(y * w + Math.min(w - 1, x + s)) * 3];
          out[i + 2] = buf[(y * w + Math.max(0, x - s)) * 3 + 2];
        }
      }
      return out;
    }
    case "scanlines":
      for (let y = 0; y < h; y++) {
        const phase = Math.floor((y / h) * op.lines * 2) % 2;
        if (phase === 0) continue;
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 3;
          buf[i] *= 1 - op.v; buf[i + 1] *= 1 - op.v; buf[i + 2] *= 1 - op.v;
        }
      }
      return buf;
  }
}

/**
 * Apply a filter once. strength is 0..100; 0 returns a byte-identical copy of the input.
 * Alpha is preserved. seed makes randomized effects (grain) reproducible per shot.
 */
export function applyFilter(src: Pixels, filterId: string, strength = 100, seed = 1): Pixels {
  const def = getFilter(filterId);
  const s = Math.max(0, Math.min(100, strength)) / 100;
  const out = new Uint8ClampedArray(src.data);
  if (def.ops.length === 0 || s === 0) return { width: src.width, height: src.height, data: out };
  const { width: w, height: h } = src;
  const n = w * h;
  let buf: Float32Array = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    buf[i * 3] = src.data[i * 4] / 255;
    buf[i * 3 + 1] = src.data[i * 4 + 1] / 255;
    buf[i * 3 + 2] = src.data[i * 4 + 2] / 255;
  }
  const rand = mulberry32(seed);
  for (const op of def.ops) buf = runOp(op, buf, w, h, rand);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const orig = src.data[i * 4 + c];
      const v = clamp01(buf[i * 3 + c]) * 255;
      out[i * 4 + c] = orig + (v - orig) * s;
    }
  }
  return { width: w, height: h, data: out };
}
