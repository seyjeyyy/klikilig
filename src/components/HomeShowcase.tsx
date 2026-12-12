"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { applyFilter, COLLECTIONS, FILTERS, getFilter } from "@/lib/filters";
import { loadFilterTextures } from "@/lib/filters/textures";
import Aurora from "./reactbits/Aurora";
import CountUp from "./reactbits/CountUp";
import ShinyText from "./reactbits/ShinyText";
import { Heart, Sparkle } from "./Shapes";

const W = 300, H = 400;
const PICKS = ["original", "milk", "seoul", "bokeh", "prism", "sun-flare", "ccd", "film-burn", "pop-art", "starry", "honey", "night-vision"].filter((id) => FILTERS.some((f) => f.id === id));
const HATS = [
  { id: "none", label: "None" }, { id: "catselfie", label: "Cat selfie", size: 0, y: 0 }, { id: "tiara", label: "Tiara", size: 1.3, y: 0.02 }, { id: "koala", label: "Koala", size: 1.6, y: 0.06 },
  { id: "cowboy", label: "Cowboy", size: 1.9, y: -0.02 }, { id: "headphones", label: "Headphones", size: 1.6, y: 0.2 },
  { id: "graduation", label: "Grad cap", size: 1.7, y: -0.05 }, { id: "beret", label: "Beret", size: 1.6, y: 0.0 },
] as const;
const MARQUEE = ["tiara", "koala", "aviator", "cowboy", "headphones", "frog", "cateye", "tiger", "beret", "goggles", "chef", "propeller", "heartcheeks", "lips", "deer", "pixelshades", "bucket", "graduation", "mouse", "monocle", "glasses3d"];
const TILE = ["#ffe0ea", "#ffeed9", "#ece4ff", "#dff5ea", "#e0efff"];

/** Original code-drawn portrait used as the "camera" for the demo. */
function drawPortrait(): ImageData {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#ffd3b8"); g.addColorStop(0.55, "#ff9fb4"); g.addColorStop(1, "#8f5a8a");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 14; i++) { x.fillStyle = `rgba(255,255,240,${0.12 + (i % 4) * 0.06})`; x.beginPath(); x.arc((i * 71) % W, 30 + ((i * 53) % 170), 8 + (i % 5) * 6, 0, Math.PI * 2); x.fill(); }
  // shoulders + neck
  x.fillStyle = "#f6f0e6"; x.beginPath(); x.ellipse(W / 2, H + 30, 135, 120, 0, Math.PI, 0); x.fill();
  x.fillStyle = "#e9b48f"; x.fillRect(W / 2 - 24, 245, 48, 50);
  // hair back
  x.fillStyle = "#3a2420"; x.beginPath(); x.ellipse(W / 2, 205, 82, 100, 0, 0, Math.PI * 2); x.fill();
  // face
  x.fillStyle = "#f0c19d"; x.beginPath(); x.ellipse(W / 2, 195, 64, 78, 0, 0, Math.PI * 2); x.fill();
  // bangs
  x.fillStyle = "#3a2420"; x.beginPath(); x.ellipse(W / 2 - 10, 140, 70, 36, -0.2, Math.PI, 0); x.fill();
  // eyes, blush, smile
  x.fillStyle = "#2b1a18"; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(W / 2 + s * 24, 195, 6, 8, 0, 0, Math.PI * 2); x.fill(); }
  x.fillStyle = "rgba(255,120,140,.35)"; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(W / 2 + s * 36, 220, 13, 8, 0, 0, Math.PI * 2); x.fill(); }
  x.strokeStyle = "#a2454f"; x.lineWidth = 4; x.lineCap = "round"; x.beginPath(); x.arc(W / 2, 222, 18, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
  return x.getImageData(0, 0, W, H);
}

const spriteCache = new Map<string, HTMLImageElement>();
function sprite(id: string, onload: () => void) {
  let img = spriteCache.get(id);
  if (!img) { img = new Image(); img.src = `/accessories/${id}.png`; spriteCache.set(id, img); }
  if (!img.complete) img.addEventListener("load", onload, { once: true });
  return img;
}

function Playground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const base = useRef<ImageData | null>(null);
  const [ready, setReady] = useState(false);
  const [filter, setFilter] = useState("seoul");
  const [hat, setHat] = useState<string>("catselfie");
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);

  // Start only when the demo scrolls near view, so the homepage loads light.
  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const io = new IntersectionObserver((e) => {
      if (!e[0].isIntersecting) return;
      io.disconnect();
      void loadFilterTextures().then(() => { base.current = drawPortrait(); setReady(true); });
    }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!ready || !base.current) return;
    let i = 0, t = 0, cancelled = false;
    const c = document.createElement("canvas"); c.width = 90; c.height = 120;
    const small = document.createElement("canvas"); small.width = W; small.height = H;
    small.getContext("2d")!.putImageData(base.current, 0, 0);
    const sctx = c.getContext("2d")!; sctx.drawImage(small, 0, 0, 90, 120);
    const src = sctx.getImageData(0, 0, 90, 120);
    const out: Record<string, string> = {};
    const step = () => {
      if (cancelled) return;
      const id = PICKS[i++];
      const r = applyFilter({ width: 90, height: 120, data: src.data }, id, 100, 3);
      sctx.putImageData(new ImageData(new Uint8ClampedArray(r.data), 90, 120), 0, 0);
      out[id] = c.toDataURL("image/jpeg", 0.8);
      setThumbs({ ...out });
      if (i < PICKS.length) t = window.setTimeout(step, 20);
    };
    step();
    return () => { cancelled = true; clearTimeout(t); };
  }, [ready]);

  useEffect(() => {
    const cv = canvasRef.current, b = base.current;
    if (!ready || !cv || !b) return;
    const ctx = cv.getContext("2d")!;
    const r = applyFilter({ width: W, height: H, data: b.data }, filter, 100, 3);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(r.data), W, H), 0, 0);
    const h = HATS.find((x) => x.id === hat);
    if (h && "size" in h) {
      const img = sprite(h.id, () => setTick((n) => n + 1));
      if (img.complete && img.naturalWidth) {
        const faceW = 128, s = h.size * faceW;
        if (h.size === 0) ctx.drawImage(img, 0, 0, W, H); // frame buddy: covers the whole photo
        else ctx.drawImage(img, W / 2 - s / 2, 118 + h.y * faceW - s / 2, s, s);
      }
    }
  }, [ready, filter, hat, tick]);

  const def = getFilter(filter);
  return (
    <div ref={wrapRef} className="grid items-center gap-8 md:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)] md:gap-12">
      <div className="relative mx-auto w-full max-w-[320px]">
        <div aria-hidden className="absolute -inset-6 rounded-[44px] bg-gradient-to-br from-cherry/25 via-[#ffb36b]/25 to-[#9b7bff]/25 blur-2xl" />
        <div className="relative rotate-[-2deg] rounded-[30px] border-[6px] border-white bg-white shadow-[0_40px_80px_-40px_rgba(67,24,32,.7)]">
          <canvas ref={canvasRef} width={W} height={H} role="img" aria-label={`Sample portrait with the ${def.name} filter`} className={`block aspect-[3/4] w-full rounded-[24px] bg-blush transition-opacity duration-500 ${ready ? "opacity-100" : "opacity-0"}`} />
          <span className="absolute left-3 top-3 rounded-full bg-black/45 px-3 py-1 text-xs font-semibold text-white backdrop-blur">{def.name}</span>
          <span className="absolute bottom-3 right-3 rounded-full bg-white/85 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-cherry">Sample</span>
        </div>
        <Heart className="absolute -right-4 top-10 h-10 w-10 rotate-12 text-cherry drop-shadow motion-safe:animate-[floaty_5s_ease-in-out_infinite]" />
        <Sparkle className="absolute -left-5 bottom-16 h-8 w-8 text-[#f2b544] drop-shadow motion-safe:animate-[floaty_6s_ease-in-out_infinite_1s]" />
      </div>

      <div>
        <p className="text-sm font-semibold uppercase tracking-[.2em]"><ShinyText text="Try it right here" color="#b31936" shineColor="#ffc2cf" speed={3} /></p>
        <h2 className="mt-1 text-4xl text-burgundy sm:text-5xl">Filters that feel like a real camera</h2>
        <p className="mt-3 max-w-lg text-lg text-ink-soft">{FILTERS.length - 1} filters in {COLLECTIONS.length} collections — light leaks and bokeh rendered in 3D, soft K-style tones and retro cams. They run on your graphics chip, so the booth stays smooth.</p>

        <p className="mt-6 text-sm font-semibold text-burgundy">Filter</p>
        <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-2" role="radiogroup" aria-label="Filter">
          {PICKS.map((id) => {
            const f = getFilter(id);
            return (
              <button key={id} type="button" role="radio" aria-checked={filter === id} onClick={() => setFilter(id)}
                className={`group shrink-0 rounded-2xl p-1 text-center transition ${filter === id ? "bg-burgundy text-cream shadow-lg" : "bg-white/70 text-ink hover:bg-white"}`}>
                <span className="block h-[72px] w-[54px] overflow-hidden rounded-xl bg-blush">
                  { }
                  {thumbs[id] && <img src={thumbs[id]} alt="" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />}
                </span>
                <span className="mt-1 block w-[54px] truncate text-[10px] font-semibold">{f.name}</span>
              </button>
            );
          })}
        </div>

        <p className="mt-4 text-sm font-semibold text-burgundy">Accessory</p>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Accessory">
          {HATS.map((h) => (
            <button key={h.id} type="button" role="radio" aria-checked={hat === h.id} onClick={() => setHat(h.id)}
              className={`flex items-center gap-1.5 rounded-full py-1.5 pl-1.5 pr-3 text-sm font-semibold transition ${hat === h.id ? "bg-cherry text-white shadow" : "bg-white/70 text-ink hover:bg-white"}`}>
              <span className="grid h-7 w-7 place-items-center overflow-hidden rounded-full bg-cream">
                { }
                {h.id !== "none" ? <img src={`/accessories/${h.id}.png`} alt="" className="h-7 w-7 object-contain" loading="lazy" /> : <span className="h-3 w-3 rounded-full border-2 border-ink-soft" />}
              </span>
              {h.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Marquee({ items, reverse = false }: { items: string[]; reverse?: boolean }) {
  return (
    <div className="group flex overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
      {[0, 1].map((k) => (
        <ul key={k} aria-hidden={k === 1} className={`flex shrink-0 gap-4 pr-4 motion-safe:animate-[marquee_48s_linear_infinite] group-hover:[animation-play-state:paused] ${reverse ? "[animation-direction:reverse]" : ""}`}>
          {items.map((id, i) => (
            <li key={id} className="grid h-24 w-24 shrink-0 place-items-center rounded-3xl border border-white/70 shadow-[0_10px_24px_-16px_rgba(67,24,32,.6)] sm:h-28 sm:w-28" style={{ background: TILE[i % TILE.length] }}>
              { }
              <img src={`/accessories/${id}.png`} alt={k === 0 ? id : ""} loading="lazy" className="h-20 w-20 object-contain transition duration-300 hover:scale-110 sm:h-24 sm:w-24" />
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

export function HomeShowcase({ accessoryCount }: { accessoryCount: number }) {
  const half = Math.ceil(MARQUEE.length / 2);
  const stats = [
    { n: 5, suffix: "", label: "people in one booth", d: "Different cities, same strip." },
    { n: FILTERS.length - 1, suffix: "", label: "filters", d: "From soft film to thermal cam." },
    { n: accessoryCount, suffix: "+", label: "face accessories", d: "Modelled and lit in 3D." },
    { n: 0, suffix: "", label: "photo uploads", d: "Cameras connect device to device." },
  ];
  return (
    <>
      <section aria-label="Filters and accessories demo" className="relative mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <Playground />
      </section>

      <section aria-labelledby="acc-title" className="pb-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="font-[family-name:var(--font-hand)] text-2xl text-cherry">Dress up together</p>
          <h2 id="acc-title" className="text-4xl text-burgundy sm:text-5xl">Hats, ears and shades that follow your face</h2>
          <p className="mt-3 max-w-xl text-lg text-ink-soft">Face tracking keeps every accessory on as you move. Mix a hat, glasses and a face sticker at once.</p>
        </div>
        <div className="mt-8 space-y-4">
          <Marquee items={MARQUEE.slice(0, half)} />
          <Marquee items={MARQUEE.slice(half)} reverse />
        </div>
      </section>

      <section aria-label="Klikilig in numbers" className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((s, i) => (
            <li key={s.label} className={`rounded-[26px] border border-rose/60 p-6 ${i === 0 ? "bg-burgundy text-cream" : "bg-ivory"}`}>
              <p className={`font-serif text-6xl tabular-nums ${i === 0 ? "text-cream" : "text-cherry"}`}><CountUp to={s.n} duration={1.4} />{s.suffix}</p>
              <p className={`mt-1 font-semibold ${i === 0 ? "text-cream" : "text-burgundy"}`}>{s.label}</p>
              <p className={`text-sm ${i === 0 ? "text-cream/75" : "text-ink-soft"}`}>{s.d}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="cta-title" className="mx-auto mb-20 max-w-6xl px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-[36px] bg-burgundy px-6 py-14 text-center text-cream sm:px-12 sm:py-20">
          <div className="pointer-events-none absolute inset-0 opacity-70" aria-hidden>
            <Aurora colorStops={["#b31936", "#ff8fa3", "#ffb36b"]} amplitude={1} blend={0.55} speed={0.5} mouseInteraction={false} />
          </div>
          { }
          <img src="/accessories/tiara.png" alt="" aria-hidden className="pointer-events-none absolute -left-6 top-6 hidden h-36 w-36 -rotate-12 sm:block motion-safe:animate-[floaty_7s_ease-in-out_infinite]" />
          { }
          <img src="/accessories/aviator.png" alt="" aria-hidden className="pointer-events-none absolute -right-4 bottom-4 hidden h-36 w-36 rotate-12 sm:block motion-safe:animate-[floaty_8s_ease-in-out_infinite_1s]" />
          <div className="relative">
            <p className="font-[family-name:var(--font-hand)] text-3xl text-[#ffd6de]">Magkalayo man,</p>
            <h2 id="cta-title" className="mx-auto max-w-2xl text-4xl text-white sm:text-6xl">isang klik lang.</h2>
            <p className="mx-auto mt-4 max-w-md text-lg text-cream/85">Make a room, send one link, and take your first strip together in under a minute.</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/create" className="btn bg-white text-lg text-burgundy shadow-xl hover:bg-cream">Create a room</Link>
              <Link href="/privacy" className="btn border-[1.5px] border-white/50 text-lg text-white hover:bg-white/10">How we keep it private</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
