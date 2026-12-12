"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ACCESSORIES, ACCESSORY_GROUPS, DEMO_POSE, drawAccessory, clearGroup, isSpriteAccessory, loadAccessorySprites, parseAccessories, toggleAccessory, type AccessoryGroup, type AccessoryId } from "@/lib/booth/accessories";
import { drawCover } from "@/lib/booth/compose";
import type { EffectsState } from "@/lib/booth/effects";
import { applyFilter, COLLECTIONS, FILTERS, getFilter, type FilterCollection } from "@/lib/filters";
import { loadFilterTextures } from "@/lib/filters/textures";

const TW = 60, TH = 80;

function sampleSource(video: HTMLVideoElement | null, mirror: boolean): ImageData {
  const c = document.createElement("canvas");
  c.width = TW; c.height = TH;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  if (video && video.readyState >= 2) drawCover(ctx, video, TW, TH, mirror);
  else {
    const g = ctx.createLinearGradient(0, 0, TW, TH);
    g.addColorStop(0, "#f6c9c0"); g.addColorStop(0.5, "#e8b597"); g.addColorStop(1, "#5b8fb0");
    ctx.fillStyle = g; ctx.fillRect(0, 0, TW, TH);
    ctx.fillStyle = "#c98b6b"; ctx.beginPath(); ctx.arc(30, 34, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#2b1a17"; ctx.beginPath(); ctx.arc(30, 28, 14, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#b31936"; ctx.fillRect(10, 56, 40, 24);
  }
  return ctx.getImageData(0, 0, TW, TH);
}

function useThumbnails(video: HTMLVideoElement | null, mirror: boolean, refreshKey: number) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    let idle = 0;
    void loadFilterTextures().then(() => {
      if (cancelled) return;
      const src = sampleSource(video, mirror);
      const c = document.createElement("canvas");
      c.width = TW; c.height = TH;
      const ctx = c.getContext("2d")!;
      const out: Record<string, string> = {};
      // Render in small batches so opening the tray never blocks the camera preview.
      let i = 0;
      const step = () => {
        if (cancelled) return;
        const end = Math.min(FILTERS.length, i + 8);
        for (; i < end; i++) {
          const f = FILTERS[i];
          const r = applyFilter({ width: TW, height: TH, data: src.data }, f.id, 100, 7);
          ctx.putImageData(new ImageData(new Uint8ClampedArray(r.data), TW, TH), 0, 0);
          out[f.id] = c.toDataURL("image/jpeg", 0.8);
        }
        setThumbs({ ...out });
        if (i < FILTERS.length) idle = window.setTimeout(step, 16);
      };
      step();
    });
    return () => { cancelled = true; clearTimeout(idle); };
  }, [video, mirror, refreshKey]);
  return thumbs;
}

const FAV_KEY = "klikilig:fav-filters";
function useFavorites() {
  const [favs, setFavs] = useState<string[]>([]);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from localStorage (external system)
      if (Array.isArray(v)) setFavs(v.filter((id) => typeof id === "string" && FILTERS.some((f) => f.id === id)));
    } catch { /* ignore */ }
  }, []);
  const toggle = (id: string) => setFavs((cur) => {
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    try { localStorage.setItem(FAV_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });
  return { favs, toggle };
}

type FilterProps = {
  filterId: string;
  strength: number;
  match: boolean;
  disabled?: boolean;
  onFilter: (id: string) => void;
  onStrength: (v: number) => void;
  onStrengthCommit: (v: number) => void;
  onMatch: (v: boolean) => void;
  video: HTMLVideoElement | null;
  mirror: boolean;
  partnerFilterName?: string;
};

const Icon = ({ d, className = "h-4 w-4" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const HEART = "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z";

export function FilterTray(p: FilterProps) {
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    if (!p.video) return;
    const t = setTimeout(() => setRefreshKey((k) => k + 1), 1200); // once the camera has a frame
    return () => clearTimeout(t);
  }, [p.video]);
  const thumbs = useThumbnails(p.video, p.mirror, refreshKey);
  const { favs, toggle } = useFavorites();
  const current = getFilter(p.filterId);
  const [view, setView] = useState<"All" | "Favorites" | FilterCollection>("All");
  const stripRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(() => {
    if (view === "Favorites") return [{ name: "Favorites", items: FILTERS.filter((f) => favs.includes(f.id)) }];
    if (view !== "All") return [{ name: view, items: FILTERS.filter((f) => f.collection === view) }];
    return [{ name: "", items: [FILTERS[0]] }, ...COLLECTIONS.map((c) => ({ name: c, items: FILTERS.filter((f) => f.collection === c) }))];
  }, [view, favs]);
  const ordered = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // Keep the selected filter in view when it changes (prev/next, shuffle, partner picks).
  const scrolledOnce = useRef(false);
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.querySelector<HTMLElement>(`[data-filter="${p.filterId}"]`);
    if (!strip || !el) return;
    const left = el.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft - strip.clientWidth / 2 + el.offsetWidth / 2;
    strip.scrollTo({ left, behavior: scrolledOnce.current ? "smooth" : "auto" });
    scrolledOnce.current = true;
  }, [p.filterId, view]);

  const step = (dir: 1 | -1) => {
    const list = ordered.length ? ordered : FILTERS;
    const i = list.findIndex((f) => f.id === p.filterId);
    p.onFilter(list[(i + dir + list.length) % list.length].id);
  };
  const shuffle = () => {
    const pool = FILTERS.slice(1).filter((f) => f.id !== p.filterId);
    p.onFilter(pool[Math.floor(Math.random() * pool.length)].id);
  };
  const isFav = favs.includes(current.id);
  const chips: ("All" | "Favorites" | FilterCollection)[] = ["All", ...(favs.length ? ["Favorites" as const] : []), ...COLLECTIONS];

  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={() => step(-1)} disabled={p.disabled} aria-label="Previous filter" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-burgundy shadow-sm transition hover:bg-blush active:scale-95 disabled:opacity-40"><Icon d="M15 6l-6 6 6 6" /></button>
        <div className="min-w-0 flex-1 text-center" aria-live="polite">
          <p className="truncate text-lg font-bold leading-tight text-burgundy">{current.name}</p>
          <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-ink-soft">{current.id === "original" ? "No filter" : current.collection}</p>
        </div>
        <button type="button" onClick={() => step(1)} disabled={p.disabled} aria-label="Next filter" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-burgundy shadow-sm transition hover:bg-blush active:scale-95 disabled:opacity-40"><Icon d="M9 6l6 6-6 6" /></button>
        <span className="mx-1 h-6 w-px bg-rose" aria-hidden />
        <button type="button" onClick={shuffle} disabled={p.disabled} aria-label="Surprise me" title="Surprise me" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-burgundy shadow-sm transition hover:bg-blush active:scale-95 disabled:opacity-40"><Icon d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" /></button>
        <button type="button" onClick={() => toggle(current.id)} disabled={current.id === "original"} aria-pressed={isFav} aria-label={isFav ? "Remove from favorites" : "Add to favorites"} title="Favorite"
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-full shadow-sm transition active:scale-95 disabled:opacity-40 ${isFav ? "bg-cherry text-white" : "bg-white text-burgundy hover:bg-blush"}`}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill={isFav ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d={HEART} /></svg>
        </button>
      </div>

      <div className="no-scrollbar -mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Filter collections">
        {chips.map((c) => (
          <button key={c} type="button" role="tab" aria-selected={view === c} onClick={() => setView(c)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${view === c ? "bg-burgundy text-cream" : "bg-white/80 text-ink hover:bg-white"}`}>
            {c === "Favorites" ? <span className="inline-flex items-center gap-1"><svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor" aria-hidden><path d={HEART} /></svg>{favs.length}</span> : c}
          </button>
        ))}
      </div>

      <div ref={stripRef} className="no-scrollbar -mx-1 flex snap-x gap-4 overflow-x-auto scroll-smooth px-1 pb-2" role="radiogroup" aria-label="Filters">
        {groups.map((group) => (
          <div key={group.name || "orig"} className="flex shrink-0 snap-start flex-col">
            {view === "All" && <span className="mb-1 h-4 text-[11px] font-semibold uppercase tracking-wider text-ink-soft">{group.name}</span>}
            <div className="flex gap-2">
              {group.items.length === 0 && <p className="py-6 text-sm text-ink-soft">Tap the heart on a filter to save it here.</p>}
              {group.items.map((f) => {
                const selected = f.id === p.filterId;
                return (
                  <button key={f.id} data-filter={f.id} role="radio" aria-checked={selected} disabled={p.disabled} onClick={() => p.onFilter(f.id)}
                    className={`group relative flex w-[68px] shrink-0 flex-col items-center gap-1 rounded-xl p-1 text-[11px] font-medium leading-tight transition ${selected ? "bg-cherry text-white shadow-md" : "text-burgundy hover:bg-blush"}`}>
                    <span className={`block h-[76px] w-[57px] overflow-hidden rounded-lg border-2 transition ${selected ? "border-white" : "border-transparent group-hover:scale-[1.03]"}`}>
                      {thumbs[f.id] ? <img src={thumbs[f.id]} alt="" className="h-full w-full object-cover" /> : <span className="block h-full w-full animate-pulse bg-rose/40" />}
                    </span>
                    {favs.includes(f.id) && <svg viewBox="0 0 24 24" className={`absolute right-1.5 top-1.5 h-3 w-3 drop-shadow ${selected ? "text-white" : "text-cherry"}`} fill="currentColor" aria-hidden><path d={HEART} /></svg>}
                    <span className="w-full truncate text-center">{f.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex min-w-[12rem] flex-1 items-center gap-3 text-sm">
          <span className="w-16 font-semibold">Strength</span>
          <input type="range" min={0} max={100} step={1} value={p.strength} disabled={p.disabled || p.filterId === "original"}
            onChange={(e) => p.onStrength(Number(e.target.value))} onPointerUp={(e) => p.onStrengthCommit(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => p.onStrengthCommit(Number((e.target as HTMLInputElement).value))}
            onDoubleClick={() => { p.onStrength(100); p.onStrengthCommit(100); }}
            className="flex-1 accent-cherry" aria-valuetext={`${p.strength}%`} title="Double-click to reset" />
          <span className="w-10 text-right tabular-nums">{p.strength}%</span>
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-cherry" checked={p.match} disabled={p.disabled} onChange={(e) => p.onMatch(e.target.checked)} />
          Match filters
        </label>
        {!p.match && p.partnerFilterName && <span className="text-xs text-ink-soft">Theirs: {p.partnerFilterName}</span>}
      </div>
    </div>
  );
}

type EffectsProps = { fx: EffectsState; disabled?: boolean; onChange: (fx: EffectsState) => void; onCommit: (fx: EffectsState) => void };

export function EffectsPanel({ fx, disabled, onChange, onCommit }: EffectsProps) {
  const rows = useMemo(() => [
    { key: "heart" as const, name: "Shared Heart", desc: "One open 3D heart across the middle. Drag it on the preview to line up your hands." },
    { key: "floating" as const, name: "Floating Hearts", desc: "Soft hearts around the edges, away from your faces." },
    { key: "starlight" as const, name: "Starlight", desc: "Subtle gold stars around everyone." },
    { key: "butterflies" as const, name: "Butterflies", desc: "Fluttering butterflies along the edges." },
    { key: "petals" as const, name: "Sakura Petals", desc: "Pink petals drifting down the frame." },
    { key: "snow" as const, name: "Snowfall", desc: "Soft, slow snowflakes drifting down." },
    { key: "bubbles" as const, name: "Bubbles", desc: "Glassy bubbles rising at the sides." },
    { key: "confetti" as const, name: "Confetti", desc: "Party confetti raining down." },
    { key: "glitter" as const, name: "Glitter", desc: "Tiny twinkles all over, like a sparkle filter." },
  ], []);
  const set = (next: EffectsState) => { onChange(next); onCommit(next); };
  return (
    <ul className="grid gap-2 sm:grid-cols-3">
      {rows.map((r) => {
        const e = fx[r.key];
        return (
          <li key={r.key} className={`rounded-2xl border p-3 ${e.on ? "border-cherry bg-white" : "border-rose bg-ivory"}`}>
            <label className="flex items-center justify-between gap-2 font-semibold">
              {r.name}
              <input type="checkbox" role="switch" className="h-5 w-5 accent-cherry" checked={e.on} disabled={disabled}
                onChange={(ev) => set({ ...fx, [r.key]: { ...e, on: ev.target.checked } })} />
            </label>
            <p className="mt-1 text-xs text-ink-soft">{r.desc}</p>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" role="switch" className="h-4 w-4 accent-cherry" checked={e.include} disabled={disabled || !e.on}
                onChange={(ev) => set({ ...fx, [r.key]: { ...e, include: ev.target.checked } })} />
              Include in photo <span className="text-xs text-ink-soft">({e.include ? "in the photo" : "guide only"})</span>
            </label>
            {r.key === "heart" && e.on && (
              <label className="mt-2 flex items-center gap-2 text-sm">
                Size
                <input type="range" min={15} max={90} value={Math.round(fx.heart.scale * 100)} disabled={disabled} className="flex-1 accent-cherry"
                  onChange={(ev) => onChange({ ...fx, heart: { ...fx.heart, scale: Number(ev.target.value) / 100 } })}
                  onPointerUp={() => onCommit(fx)} onKeyUp={() => onCommit(fx)} />
              </label>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function AccessoryTray({ value, onChange, status, disabled }: { value: string; onChange: (set: string) => void; status: "idle" | "loading" | "ready" | "error" | "noface"; disabled?: boolean }) {
  const worn = parseAccessories(value);
  const info = (id: string) => ACCESSORIES.find((a) => a.id === id);
  const [group, setGroup] = useState<AccessoryGroup>((info(worn[0] ?? "")?.group as AccessoryGroup | "" | undefined) || "Animals");
  const countIn = (g: string) => worn.filter((id) => info(id)?.group === g).length;
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Accessory type">
        {ACCESSORY_GROUPS.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={group === g} onClick={() => setGroup(g)}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${group === g ? "bg-cherry text-white" : "bg-white/70 text-ink hover:bg-white"}`}>
            {g}{countIn(g) > 0 && <span className={`ml-1.5 inline-grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] ${group === g ? "bg-white text-cherry" : "bg-cherry text-white"}`}>{countIn(g)}</span>}
          </button>
        ))}
      </div>
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {ACCESSORIES.filter((a) => a.id === "none" || a.group === group).map((a) => (
          <li key={a.id}>
            <button type="button" disabled={disabled} aria-pressed={a.id === "none" ? countIn(group) === 0 : worn.includes(a.id)} onClick={() => onChange(a.id === "none" ? clearGroup(value, group) : toggleAccessory(value, a.id))}
              className={`relative flex w-full flex-col items-center gap-1 rounded-2xl border-2 p-1.5 text-xs font-semibold transition ${(a.id === "none" ? countIn(group) === 0 : worn.includes(a.id)) ? "border-cherry bg-white" : "border-transparent bg-white/60 hover:border-rose"}`}>
              {a.id !== "none" && worn.includes(a.id) && <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-cherry text-white" aria-hidden><svg viewBox="0 0 12 12" className="h-3 w-3"><path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span>}
              <AccessoryThumb id={a.id} />
              {a.name}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        {worn.length ? <>
          <span className="font-semibold text-ink">Wearing:</span>
          {worn.map((id) => <button key={id} type="button" disabled={disabled} onClick={() => onChange(toggleAccessory(value, id))} className="rounded-full bg-white px-2.5 py-1 font-semibold text-ink hover:bg-blush" aria-label={`Remove ${info(id)?.name}`}>{info(id)?.name} <span aria-hidden>×</span></button>)}
          <button type="button" disabled={disabled} onClick={() => onChange("none")} className="ml-1 font-semibold text-cherry underline">Clear all</button>
        </> : <span className="text-ink-soft">Tap several to mix them — like a cap, shades and a mustache.</span>}
      </div>
      <p className="mt-2 text-xs text-ink-soft" role="status">
        {status === "loading" ? "Starting face tracking…" : status === "error" ? "Face tracking couldn’t start on this device." : status === "noface" ? "Look at the camera so we can find your face." : "Only you choose yours. Face tracking runs on your device — nothing is uploaded."}
      </p>
    </div>
  );
}

function AccessoryThumb({ id }: { id: AccessoryId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let alive = true;
    const w = 180, h = 240; // 2x for crisp Blender sprites
    c.width = w; c.height = h;
    const ctx = c.getContext("2d")!;
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#fde8e2"); bg.addColorStop(1, "#f7d3cb");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#f1c3a5";
      ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.62, w * 0.27, h * 0.24, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#431820";
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(w * 0.5 + s * w * 0.1, h * 0.58, 4.4, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = "#431820"; ctx.lineWidth = 3; ctx.lineCap = "round";
      ctx.beginPath(); ctx.arc(w * 0.5, h * 0.7, w * 0.06, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      drawAccessory(ctx, id, DEMO_POSE, w, h);
    };
    draw();
    if (isSpriteAccessory(id)) void loadAccessorySprites().then(() => { if (alive) draw(); });
    return () => { alive = false; };
  }, [id]);
  return <canvas ref={ref} className="aspect-[3/4] w-full rounded-xl" aria-hidden />;
}
