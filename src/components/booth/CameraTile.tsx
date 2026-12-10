"use client";
import { useEffect, useRef } from "react";
import { drawAccessory } from "@/lib/booth/accessories";
import { drawCover } from "@/lib/booth/compose";
import type { FacePose } from "@/lib/booth/face";
import { applyFilter } from "@/lib/filters";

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

/** Live preview. Uses the SAME filter function and crop/mirror math as capture. */
export function CameraTile({ stream, mirror, filterId, strength, label, badge, overlay, placeholder, muted = true, onVideo, accessory }: Props) {
  const accRef = useRef(accessory);
  useEffect(() => { accRef.current = accessory; }, [accessory]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
    let raf = 0;
    let level = 0;
    const times: number[] = [];
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const v = videoRef.current, c = canvasRef.current;
      if (!v || !c || v.readyState < 2) return;
      const [w, h] = SIZES[level];
      if (c.width !== w) { c.width = w; c.height = h; }
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      const { mirror, filterId, strength } = params.current;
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
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        times.length = 0;
        // Slow phone: lower preview resolution (export resolution is unaffected).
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
      {stream ? <canvas ref={canvasRef} className="h-full w-full object-cover" aria-hidden /> : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-3 text-center text-cream">{placeholder}</div>
      )}
      <figcaption className="absolute left-2 top-2 rounded-full bg-ivory/90 px-2.5 py-1 text-xs font-semibold text-burgundy sm:left-3 sm:top-3 sm:text-sm">{label}</figcaption>
      {badge && <div className="absolute right-2 top-2 sm:right-3 sm:top-3">{badge}</div>}
      {overlay}
    </figure>
  );
}
