"use client";
import { useEffect, useMemo, useState } from "react";
import { drawCover } from "@/lib/booth/compose";
import type { EffectsState } from "@/lib/booth/effects";
import { applyFilter, COLLECTIONS, FILTERS } from "@/lib/filters";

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
    const src = sampleSource(video, mirror);
    const c = document.createElement("canvas");
    c.width = TW; c.height = TH;
    const ctx = c.getContext("2d")!;
    const out: Record<string, string> = {};
    for (const f of FILTERS) {
      const r = applyFilter({ width: TW, height: TH, data: src.data }, f.id, 100, 7);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(r.data), TW, TH), 0, 0);
      out[f.id] = c.toDataURL("image/jpeg", 0.8);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- thumbnails come from the live <video> (external system)
    setThumbs(out);
  }, [video, mirror, refreshKey]);
  return thumbs;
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

export function FilterTray(p: FilterProps) {
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    if (!p.video) return;
    const t = setTimeout(() => setRefreshKey((k) => k + 1), 1200); // once the camera has a frame
    return () => clearTimeout(t);
  }, [p.video]);
  const thumbs = useThumbnails(p.video, p.mirror, refreshKey);
  const original = FILTERS[0];
  return (
    <div>
      <div className="no-scrollbar -mx-1 flex snap-x gap-4 overflow-x-auto px-1 pb-2" role="radiogroup" aria-label="Filters">
        {[{ name: "", items: [original] }, ...COLLECTIONS.map((c) => ({ name: c, items: FILTERS.filter((f) => f.collection === c) }))].map((group) => (
          <div key={group.name || "orig"} className="flex shrink-0 snap-start flex-col">
            <span className="mb-1 h-4 text-[11px] font-semibold uppercase tracking-wider text-ink-soft">{group.name}</span>
            <div className="flex gap-2">
              {group.items.map((f) => {
                const selected = f.id === p.filterId;
                return (
                  <button key={f.id} role="radio" aria-checked={selected} disabled={p.disabled} onClick={() => p.onFilter(f.id)}
                    className={`flex w-[64px] shrink-0 flex-col items-center gap-1 rounded-xl p-1 text-[11px] leading-tight ${selected ? "bg-cherry text-white" : "text-burgundy hover:bg-blush"}`}>
                    <span className={`block h-[72px] w-[54px] overflow-hidden rounded-lg border-2 ${selected ? "border-white" : "border-transparent"}`}>
                      {thumbs[f.id] ? <img src={thumbs[f.id]} alt="" className="h-full w-full object-cover" /> : <span className="block h-full w-full bg-rose/40" />}
                    </span>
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
            className="flex-1 accent-cherry" aria-valuetext={`${p.strength}%`} />
          <span className="w-10 text-right tabular-nums">{p.strength}%</span>
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-cherry" checked={p.match} disabled={p.disabled} onChange={(e) => p.onMatch(e.target.checked)} />
          Match filters
        </label>
        {!p.match && p.partnerFilterName && <span className="text-xs text-ink-soft">Partner: {p.partnerFilterName}</span>}
      </div>
    </div>
  );
}

type EffectsProps = { fx: EffectsState; disabled?: boolean; onChange: (fx: EffectsState) => void; onCommit: (fx: EffectsState) => void };

export function EffectsPanel({ fx, disabled, onChange, onCommit }: EffectsProps) {
  const rows = useMemo(() => [
    { key: "heart" as const, name: "Shared Heart", desc: "One open 3D heart across the middle. Drag it on the preview to line up your hands." },
    { key: "floating" as const, name: "Floating Hearts", desc: "Soft hearts around the edges, away from your faces." },
    { key: "starlight" as const, name: "Starlight", desc: "Subtle gold stars around the pair." },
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
