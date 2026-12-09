"use client";
import { useEffect, useRef, useState } from "react";
import { renderFront, type EditorState, type FrameStyle, type Layout } from "@/lib/booth/compose";

const FRAMES: { id: FrameStyle; label: string }[] = [
  { id: "cream", label: "Cream" }, { id: "film", label: "Film" }, { id: "lace", label: "Lace" }, { id: "gingham", label: "Gingham" }, { id: "floral", label: "Floral" },
];
const STICKERS = ["♡", "💌", "✨", "🌸", "🎀", "⭐", "😘", "🥹", "🍓", "☕"];
const INKS = ["#B31936", "#431820", "#FFFFFF", "#E8B84A"];

type Props = {
  layout: Layout;
  editor: EditorState;
  shots: (HTMLCanvasElement | null)[];
  onChange: (next: EditorState) => void;
  onUndo: () => void;
  canUndo: boolean;
  onRetake: (shotIndex: number) => void;
  disabled?: boolean;
  onFront?: (c: HTMLCanvasElement) => void;
};

export function StripEditor({ layout, editor, shots, onChange, onUndo, canUndo, onRetake, disabled, onFront }: Props) {
  const previewRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<"move" | "draw">("move");
  const [ink, setInk] = useState(INKS[0]);
  const drag = useRef<{ kind: "sticker"; id: string } | { kind: "doodle"; points: [number, number][] } | null>(null);
  const [liveDoodle, setLiveDoodle] = useState<[number, number][] | null>(null);
  const [liveSticker, setLiveSticker] = useState<{ id: string; x: number; y: number } | null>(null);

  // Re-render the full-size front whenever anything changes (rAF-debounced).
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const view: EditorState = {
        ...editor,
        stickers: editor.stickers.map((s) => (liveSticker && s.id === liveSticker.id ? { ...s, x: liveSticker.x, y: liveSticker.y } : s)),
        doodles: liveDoodle ? [...editor.doodles, { id: "live", color: ink, width: 0.008, points: liveDoodle }] : editor.doodles,
      };
      const front = renderFront(layout, view, shots);
      const c = previewRef.current;
      if (!c) return;
      c.width = front.width; c.height = front.height;
      c.getContext("2d")!.drawImage(front, 0, 0);
      if (!liveDoodle && !liveSticker) onFront?.(front);
    });
    return () => cancelAnimationFrame(id);
  }, [layout, editor, shots, liveDoodle, liveSticker, ink, onFront]);

  const rel = (e: React.PointerEvent): [number, number] => {
    const r = previewRef.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };

  const down = (e: React.PointerEvent) => {
    if (disabled) return;
    const [x, y] = rel(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    if (tool === "draw") { drag.current = { kind: "doodle", points: [[x, y]] }; setLiveDoodle([[x, y]]); return; }
    const c = previewRef.current!;
    const hit = [...editor.stickers].reverse().find((s) => Math.hypot((s.x - x) * c.width, (s.y - y) * c.height) < s.size * c.width * 0.6);
    if (hit) { drag.current = { kind: "sticker", id: hit.id }; setLiveSticker({ id: hit.id, x, y }); }
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = rel(e);
    if (d.kind === "doodle") { d.points.push([x, y]); setLiveDoodle([...d.points]); }
    else setLiveSticker({ id: d.id, x, y });
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "doodle") {
      setLiveDoodle(null);
      if (d.points.length > 1) {
        const pts = d.points.filter((_, i) => i % 2 === 0 || i === d.points.length - 1).slice(0, 400).map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000] as [number, number]);
        onChange({ ...editor, doodles: [...editor.doodles, { id: crypto.randomUUID(), color: ink, width: 0.008, points: pts }].slice(-40) });
      }
    } else if (liveSticker) {
      onChange({ ...editor, stickers: editor.stickers.map((s) => (s.id === d.id ? { ...s, x: liveSticker.x, y: liveSticker.y } : s)) });
      setLiveSticker(null);
    }
  };

  const field = (k: "names" | "date" | "caption" | "placeHost" | "placeGuest", max: number) => ({
    value: editor[k], maxLength: max, disabled,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...editor, [k]: e.target.value.slice(0, max) }),
  });

  const moveShot = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= editor.order.length) return;
    const order = [...editor.order];
    [order[i], order[j]] = [order[j], order[i]];
    onChange({ ...editor, order });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,320px)_1fr]">
      <div>
        <canvas ref={previewRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          className={`mx-auto block max-h-[70dvh] w-auto max-w-full touch-none rounded-lg shadow-lg ${tool === "draw" ? "cursor-crosshair" : "cursor-grab"}`}
          role="img" aria-label="Photo strip preview. Drag stickers to move them, or switch to Draw to doodle." />
      </div>
      <div className="space-y-4">
        <fieldset>
          <legend className="label">Frame</legend>
          <div className="flex flex-wrap gap-2">
            {FRAMES.map((f) => (
              <button key={f.id} disabled={disabled} aria-pressed={editor.frame === f.id} onClick={() => onChange({ ...editor, frame: f.id })}
                className={`rounded-full border-2 px-3 py-1.5 text-sm font-semibold ${editor.frame === f.id ? "border-cherry bg-cherry text-white" : "border-rose bg-white"}`}>{f.label}</button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Names</span><input className="field" placeholder="Ria & Migs" {...field("names", 40)} /></label>
          <label className="block"><span className="label">Date</span><input className="field" {...field("date", 30)} /></label>
          <label className="block sm:col-span-2"><span className="label">Caption</span><input className="field" {...field("caption", 60)} /></label>
          <label className="block"><span className="label">Host’s place <span className="font-normal text-ink-soft">(optional)</span></span><input className="field" placeholder="Manila" {...field("placeHost", 24)} /></label>
          <label className="block"><span className="label">Guest’s place <span className="font-normal text-ink-soft">(optional)</span></span><input className="field" placeholder="Cebu" {...field("placeGuest", 24)} /></label>
        </div>
        <fieldset>
          <legend className="label">Stickers</legend>
          <div className="flex flex-wrap gap-1">
            {STICKERS.map((s) => (
              <button key={s} disabled={disabled} aria-label={`Add sticker ${s}`} className="grid h-11 w-11 place-items-center rounded-xl bg-white text-2xl hover:bg-blush"
                onClick={() => onChange({ ...editor, stickers: [...editor.stickers, { id: crypto.randomUUID(), emoji: s, x: 0.2 + Math.random() * 0.6, y: 0.1 + Math.random() * 0.15, size: 0.09 }].slice(-30) })}>{s}</button>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          <button className={`btn !min-h-11 ${tool === "draw" ? "btn-primary" : "btn-secondary"}`} aria-pressed={tool === "draw"} onClick={() => setTool(tool === "draw" ? "move" : "draw")} disabled={disabled}>
            {tool === "draw" ? "Drawing — tap to stop" : "Draw"}
          </button>
          {tool === "draw" && INKS.map((c) => (
            <button key={c} aria-label={`Ink ${c}`} aria-pressed={ink === c} onClick={() => setInk(c)} className={`h-9 w-9 rounded-full border-2 ${ink === c ? "border-burgundy" : "border-rose"}`} style={{ background: c }} />
          ))}
          <button className="btn btn-secondary !min-h-11" onClick={onUndo} disabled={!canUndo || disabled}>Undo</button>
        </div>
        <fieldset>
          <legend className="label">Photos</legend>
          <ol className="grid gap-2">
            {editor.order.map((shotIdx, i) => (
              <li key={i} className="flex items-center gap-3 rounded-2xl bg-white p-2">
                {shots[shotIdx] ? <ShotThumb canvas={shots[shotIdx]!} /> : <span className="h-10 w-16 rounded bg-blush" />}
                <span className="flex-1 text-sm font-semibold">Photo {i + 1}</span>
                <button className="btn-ghost rounded-full text-sm" aria-label={`Move photo ${i + 1} up`} disabled={i === 0 || disabled} onClick={() => moveShot(i, -1)}>↑</button>
                <button className="btn-ghost rounded-full text-sm" aria-label={`Move photo ${i + 1} down`} disabled={i === editor.order.length - 1 || disabled} onClick={() => moveShot(i, 1)}>↓</button>
                <button className="btn btn-secondary !min-h-10 !px-3 !py-1 text-sm" onClick={() => onRetake(shotIdx)} disabled={disabled}>Retake</button>
              </li>
            ))}
          </ol>
        </fieldset>
      </div>
    </div>
  );
}

function ShotThumb({ canvas }: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = 96; c.height = 64;
    c.getContext("2d")!.drawImage(canvas, 0, 0, 96, 64);
  }, [canvas]);
  return <canvas ref={ref} className="h-10 w-16 rounded" aria-hidden />;
}
