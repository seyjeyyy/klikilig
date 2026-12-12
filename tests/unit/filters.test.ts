import { describe, expect, it } from "vitest";
import { applyFilter, COLLECTIONS, FILTERS, FILTER_IDS, type Pixels } from "@/lib/filters";

function sample(w = 120, h = 160): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const tex = ((x * 7 + y * 13) % 17) * 5; // photo-like fine detail
    data[i] = (x * 200) / w + tex; data[i + 1] = (y * 200) / h + tex; data[i + 2] = ((x + y) * 127) / (w + h) + 60; data[i + 3] = 255;
  }
  return { width: w, height: h, data };
}
const diff = (a: Pixels, b: Pixels) => { let d = 0; for (let i = 0; i < a.data.length; i++) d += Math.abs(a.data[i] - b.data[i]); return d / a.data.length; };
const isGray = (p: Pixels) => { for (let i = 0; i < p.data.length; i += 4) if (Math.abs(p.data[i] - p.data[i + 1]) > 2 || Math.abs(p.data[i + 1] - p.data[i + 2]) > 2) return false; return true; };

describe("filters", () => {
  it("has Original plus 53 filters across 10 collections", () => {
    expect(FILTERS[0].id).toBe("original");
    expect(FILTERS.length).toBe(54);
    expect(new Set(FILTER_IDS).size).toBe(54);
    expect(COLLECTIONS.length).toBe(10);
    for (const c of COLLECTIONS) expect(FILTERS.filter((f) => f.collection === c).length).toBeGreaterThanOrEqual(3);
  });

  it("names match the spec", () => {
    const names = FILTERS.slice(1).map((f) => f.name);
    expect(names).toEqual([
      "Rose", "Peach", "Lavender", "Cream", "Dreamy", "Golden Hour",
      "Milk", "Latte", "Seoul", "Honey", "Glass Skin",
      "Prism", "Bokeh", "Sun Flare", "Film Burn", "Rainbow", "Starry",
      "Film 90", "Disposable", "Polaroid", "Sepia", "Faded", "Cinema",
      "CCD 2005", "Super 8", "Thermal", "Night Vision", "Pop Art", "Halftone",
      "Classic Mono", "Noir", "Silver", "Matte", "High Contrast",
      "Sunset", "Ocean", "Neon",
      "VHS", "Grain", "Duotone", "Pixel", "Fisheye", "Light Leak",
      "Candy", "Bubblegum", "Y2K", "Disco", "Comic", "Glow",
      "Lantern", "Autumn", "Summer", "Midnight",
    ]);
  });

  it("0% strength matches Original byte-for-byte for every filter", () => {
    const src = sample();
    for (const f of FILTERS) expect(Array.from(applyFilter(src, f.id, 0, 3).data)).toEqual(Array.from(src.data));
  });

  it("every non-original filter visibly changes pixels at 100%", () => {
    const src = sample();
    for (const f of FILTERS.slice(1)) expect(diff(applyFilter(src, f.id, 100, 3), src), f.id).toBeGreaterThan(1.5);
  });

  it("filters are visibly distinct from each other", () => {
    const src = sample();
    const outs = FILTERS.slice(1).map((f) => [f.id, applyFilter(src, f.id, 100, 3)] as const);
    for (let i = 0; i < outs.length; i++) for (let j = i + 1; j < outs.length; j++) {
      expect(diff(outs[i][1], outs[j][1]), `${outs[i][0]} vs ${outs[j][0]}`).toBeGreaterThan(0.8);
    }
  });

  it("monochrome filters produce gray output", () => {
    const src = sample();
    for (const id of ["classic-mono", "noir", "high-contrast"]) expect(isGray(applyFilter(src, id, 100, 1)), id).toBe(true);
  });

  it("Matte raises blacks", () => {
    const black: Pixels = { width: 4, height: 4, data: new Uint8ClampedArray(64).map((_, i) => (i % 4 === 3 ? 255 : 0)) };
    expect(applyFilter(black, "matte", 100).data[0]).toBeGreaterThan(30);
    expect(applyFilter(black, "classic-mono", 100).data[0]).toBeLessThan(5);
  });

  it("Pixel reduces spatial resolution into uniform blocks", () => {
    const out = applyFilter(sample(80, 80), "pixel", 100);
    const cell = Math.round(80 / 28);
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) expect(out.data[(y * 80 + x) * 4]).toBe(out.data[0]);
  });

  it("Fisheye changes geometry but keeps the centre", () => {
    const src: Pixels = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
    for (let i = 0; i < 64 * 64; i++) { src.data[i * 4] = (i % 64) * 4; src.data[i * 4 + 1] = Math.floor(i / 64) * 4; src.data[i * 4 + 2] = 90; src.data[i * 4 + 3] = 255; }
    const out = applyFilter(src, "fisheye", 100);
    const c = (32 * 64 + 32) * 4;
    expect(Math.abs(out.data[c] - src.data[c])).toBeLessThan(6);
    expect(diff(out, src)).toBeGreaterThan(1.5);
  });

  it("Light Leak is directional (strongest at the top-left)", () => {
    const flat: Pixels = { width: 40, height: 40, data: new Uint8ClampedArray(40 * 40 * 4).map((_, i) => (i % 4 === 3 ? 255 : 80)) };
    const out = applyFilter(flat, "light-leak", 100);
    const tl = out.data[0], br = out.data[(39 * 40 + 39) * 4];
    expect(tl).toBeGreaterThan(br + 40);
  });

  it("grain is deterministic per seed and varies across seeds", () => {
    const src = sample();
    expect(Array.from(applyFilter(src, "grain", 100, 42).data)).toEqual(Array.from(applyFilter(src, "grain", 100, 42).data));
    expect(diff(applyFilter(src, "grain", 100, 42), applyFilter(src, "grain", 100, 43))).toBeGreaterThan(1);
  });

  it("preserves alpha and unknown ids fall back to Original", () => {
    const src = sample();
    const out = applyFilter(src, "noir", 100);
    for (let i = 3; i < out.data.length; i += 4) expect(out.data[i]).toBe(255);
    expect(Array.from(applyFilter(src, "does-not-exist", 100).data)).toEqual(Array.from(src.data));
  });
});
