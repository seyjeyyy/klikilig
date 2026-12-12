"use client";
import { useEffect, useRef } from "react";
import { drawAccessory } from "@/lib/booth/accessories";
import { drawCover } from "@/lib/booth/compose";
import type { FacePose } from "@/lib/booth/face";
import { applyFilter } from "@/lib/filters";
import { GLFilterRenderer } from "@/lib/filters/gl";
import { loadFilterTextures } from "@/lib/filters/textures";
import { getPrefs } from "@/lib/prefs";

type Props = {
  stream: MediaStream | null;
  mirror: boolean;
  filterId: string;
  strength: number;
  label: string;
  badge?: React.ReactNode;
  overlay?: React.ReactNode;
  placeholder?: React.ReactNode;
  muted?: boolean;
  onVideo?: (v: HTMLVideoElement | null) => void;
  /** Called every frame: the face accessory to draw on top (already in tile coordinates). */
  accessory?: () => { id: string; pose: FacePose | null } | null;
};

const SIZES: [number, number][] = [[360, 480], [270, 360], [180, 240]];

/** Live preview. WebGL shader compiled from the same filter definition as capture (CPU fallback). */
export function CameraTile({ stream, mirror, filterId, strength, label, badge, overlay, placeholder, muted = true, onVideo, accessory }: Props) {
  const accRef = useRef(accessory);
  useEffect(() => { accRef.current = accessory; }, [accessory]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const topRef = useRef<HTMLCanvasElement>(null);
  const params = useRef({ mirror, filterId, strength });
  useEffect(() => { params.current = { mirror, filterId, strength }; }, [mirror, filterId, strength]);

  useEffect(() => { onVideo?.(videoRef.current); return () => onVideo?.(null); }, [onVideo]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.srcObject !== stream) v.srcObject = stream;
    if (stream) v.play().catch(() => undefined);
  }, [stream]);

  useEffect(() => {
    if (!stream) return;
    void loadFilterTextures();
    const glCanvas = canvasRef.current, top = topRef.current;
    const gl = glCanvas ? GLFilterRenderer.create(glCanvas) : null;
    const saver = getPrefs().previewQuality === "saver";
    const GL_W = saver ? 360 : 480, GL_H = saver ? 480 : 640;
    let raf = 0;
    let level = saver ? 1 : 0;
    let topDirty = true;
    const times: number[] = [];
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const v = videoRef.current;
      if (!v || !top || v.readyState < 2) return;
      const { mirror, filterId, strength } = params.current;
      // GPU path: filter runs in a shader, the 2D layer on top only holds accessories.
      if (gl && gl.render(v, GL_W, GL_H, mirror, filterId, strength)) {
        if (top.width !== GL_W) { top.width = GL_W; top.height = GL_H; }
        const ctx = top.getContext("2d");
        if (!ctx) return;
        const a = accRef.current?.();
        if (a || topDirty) { ctx.clearRect(0, 0, GL_W, GL_H); topDirty = false; }
        if (a) { drawAccessory(ctx, a.id, a.pose, GL_W, GL_H); topDirty = true; }
        return;
      }
      // CPU fallback (no WebGL): same filter function as capture, adaptive resolution.
      const [w, h] = SIZES[level];
      if (top.width !== w) { top.width = w; top.height = h; }
      const ctx = top.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      topDirty = true;
      drawCover(ctx, v, w, h, mirror);
      const drawAcc = () => { const a = accRef.current?.(); if (a) drawAccessory(ctx, a.id, a.pose, w, h); };
      if (filterId === "original" || strength === 0) { drawAcc(); return; }
      const t0 = performance.now();
      const img = ctx.getImageData(0, 0, w, h);
      const out = applyFilter({ width: w, height: h, data: img.data }, filterId, strength, 7);
      img.data.set(out.data);
      ctx.putImageData(img, 0, 0);
      drawAcc();
      times.push(performance.now() - t0);
      if (times.length >= 20) {
        const avg = times.reduce((x, y) => x + y, 0) / times.length;
        times.length = 0;
        if (avg > 30 && level < SIZES.length - 1) level++;
        else if (avg < 8 && level > 0) level--;
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [stream]);

  return (
    <figure className="relative aspect-[3/4] w-full overflow-hidden bg-burgundy/90" aria-label={label}>
      <video ref={videoRef} playsInline muted={muted} autoPlay className="pointer-events-none absolute h-px w-px opacity-0" aria-hidden />
      {stream ? <>
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full object-cover" aria-hidden />
        <canvas ref={topRef} className="absolute inset-0 h-full w-full object-cover" aria-hidden />
      </> : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-3 text-center text-cream">{placeholder}</div>
      )}
      <figcaption className="absolute left-2 top-2 rounded-full bg-ivory/90 px-2.5 py-1 text-xs font-semibold text-burgundy sm:left-3 sm:top-3 sm:text-sm">{label}</figcaption>
      {badge && <div className="absolute right-2 top-2 sm:right-3 sm:top-3">{badge}</div>}
      {overlay}
    </figure>
  );
}
