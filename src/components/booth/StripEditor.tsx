"use client";
import { useEffect, useRef, useState } from "react";
import { FONTS_LIST, FRAMES, fontFamily, renderFront, type EditorState, type Layout, type Sticker } from "@/lib/booth/compose";

const STICKER_PACKS: { id: string; label: string; items: string[] }[] = [
  { id: "love", label: "Love", items: ["♡", "💌", "💕", "💖", "😘", "🥰", "💋", "🌹", "💐", "🫶"] },
  { id: "cute", label: "Cute", items: ["✨", "🎀", "🌸", "⭐", "🥹", "🐱", "🐶", "🐰", "🧸", "🦋"] },
  { id: "party", label: "Party", items: ["🎉", "🎂", "🎈", "🥳", "🎁", "🍾", "🪩", "👑", "🔥", "💯"] },
  { id: "pinoy", label: "Pinoy", items: ["🇵🇭", "🥭", "🏝️", "🌴", "🍚", "🍢", "🌅", "🛵", "☀️", "🌊"] },
  { id: "food", label: "Food", items: ["🍓", "☕", "🧋", "🍰", "🍩", "🍕", "🍜", "🍦", "🍫", "🥟"] },
  { id: "seasons", label: "Seasons", items: ["🎄", "⛄", "❄️", "🎅", "🌙", "🎃", "🌷", "🍂", "🌈", "☔"] },
];
const LABELS = ["kilig!", "miss you", "love you", "besties", "sana all", "ingat", "happy bday!", "Merry Christmas", "barkada", "forever"];
const LABEL_COLORS = ["#B31936", "#E0457B", "#7B61FF", "#1F6B3A", "#F08A24", "#1D3557"];
const INKS = ["#B31936", "#431820", "#FFFFFF", "#E8B84A", "#4CC9F0", "#3DDC97"];
const TEXT_COLORS = ["", "#431820", "#B31936", "#FFFFFF", "#111111", "#1F4D3A", "#3B2A5A"];

type Props = {
  layout: Layout;
  aspect: number;
  editor: EditorState;
  shots: (HTMLCanvasElement | null)[];
  onChange: (next: EditorState) => void;
  onUndo: () => void;
  canUndo: boolean;
  onRetake: (shotIndex: number) => void;
  /** False once the group has changed: the old group can't be photographed again. */
  canRetake?: boolean;
  disabled?: boolean;
  onFront?: (c: HTMLCanvasElement) => void;
};

export function StripEditor({ layout, aspect, editor, shots, onChange, onUndo, canUndo, onRetake, canRetake = true, disabled, onFront }: Props) {
  const previewRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<"move" | "draw">("move");
  const [ink, setInk] = useState(INKS[0]);
  const [pack, setPack] = useState(STICKER_PACKS[0].id);
  const [selected, setSelected] = useState<string | null>(null);
  const drag = useRef<{ kind: "sticker"; id: string } | { kind: "doodle"; points: [number, number][] } | null>(null);
  const [liveDoodle, setLiveDoodle] = useState<[number, number][] | null>(null);
  const [liveSticker, setLiveSticker] = useState<{ id: string; x: number; y: number } | null>(null);
  const sel = editor.stickers.find((s) => s.id === selected) ?? null;

  // Re-render the full-size front whenever anything changes (rAF-debounced).
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const view: EditorState = {
        ...editor,
        stickers: editor.stickers.map((s) => (liveSticker && s.id === liveSticker.id ? { ...s, x: liveSticker.x, y: liveSticker.y } : s)),
        doodles: liveDoodle ? [...editor.doodles, { id: "live", color: ink, width: 0.008, points: liveDoodle }] : editor.doodles,
      };
      const front = renderFront(layout, view, shots, aspect);
      const c = previewRef.current;
      if (!c) return;
      c.width = front.width; c.height = front.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(front, 0, 0);
      const s = view.stickers.find((k) => k.id === selected);
      if (s) {
        // Selection ring (preview only, never exported).
        ctx.save();
        ctx.strokeStyle = "#B31936"; ctx.setLineDash([10, 8]); ctx.lineWidth = Math.max(3, c.width * 0.004);
        const r = s.size * c.width * (s.kind === "label" ? 0.9 : 0.65);
        ctx.beginPath(); ctx.arc(s.x * c.width, s.y * c.height, r, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      if (!liveDoodle && !liveSticker) onFront?.(front);
    });
    return () => cancelAnimationFrame(id);
  }, [layout, aspect, editor, shots, liveDoodle, liveSticker, ink, onFront, selected]);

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
    const hit = [...editor.stickers].reverse().find((s) => Math.hypot((s.x - x) * c.width, (s.y - y) * c.height) < s.size * c.width * (s.kind === "label" ? 1 : 0.6));
    setSelected(hit?.id ?? null);
    if (hit) { drag.current = { kind: "sticker", id: hit.id }; setLiveSticker({ id: hit.id, x: hit.x, y: hit.y }); }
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
      const orig = editor.stickers.find((s) => s.id === d.id);
      if (orig && (orig.x !== liveSticker.x || orig.y !== liveSticker.y)) {
        onChange({ ...editor, stickers: editor.stickers.map((s) => (s.id === d.id ? { ...s, x: Math.round(liveSticker.x * 1000) / 1000, y: Math.round(liveSticker.y * 1000) / 1000 } : s)) });
      }
      setLiveSticker(null);
    }
  };

  const addSticker = (s: Omit<Sticker, "id" | "x" | "y" | "rot">) => {
    const id = crypto.randomUUID();
    // eslint-disable-next-line react-hooks/purity -- click handler, not render
    const x = 0.2 + Math.random() * 0.6, y = 0.08 + Math.random() * 0.2;
    onChange({ ...editor, stickers: [...editor.stickers, { ...s, id, x, y, rot: 0 }].slice(-40) });
    setSelected(id);
    setTool("move");
  };
  const updateSel = (patch: Partial<Sticker>) => {
    if (!sel) return;
    onChange({ ...editor, stickers: editor.stickers.map((s) => (s.id === sel.id ? { ...s, ...patch } : s)) });
  };

  const field = (k: "names" | "date" | "caption" | "place", max: number) => ({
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

  const chip = (active: boolean) => `rounded-full border-2 px-3 py-1.5 text-sm font-semibold ${active ? "border-cherry bg-cherry text-white" : "border-rose bg-white"}`;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,340px)_1fr]">
      <div className="lg:sticky lg:top-4 lg:self-start">
        <canvas ref={previewRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          className={`mx-auto block max-h-[70dvh] w-auto max-w-full touch-none rounded-lg shadow-lg ${tool === "draw" ? "cursor-crosshair" : "cursor-grab"}`}
          role="img" aria-label="Photo strip preview. Tap a sticker to select it, drag to move it, or switch to Draw to doodle." />
        {sel && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 rounded-2xl bg-white p-2 text-sm" role="group" aria-label="Selected sticker">
            <span className="font-semibold">Sticker:</span>
            <button className="btn btn-secondary !min-h-10 !px-3" aria-label="Make smaller" onClick={() => updateSel({ size: Math.max(0.03, sel.size * 0.8) })} disabled={disabled}>－</button>
            <button className="btn btn-secondary !min-h-10 !px-3" aria-label="Make bigger" onClick={() => updateSel({ size: Math.min(0.4, sel.size * 1.25) })} disabled={disabled}>＋</button>
            <button className="btn btn-secondary !min-h-10 !px-3" aria-label="Rotate" onClick={() => updateSel({ rot: Math.round((sel.rot + Math.PI / 12) * 1000) / 1000 })} disabled={disabled}>↻</button>
            <button className="btn btn-secondary !min-h-10 !px-3" onClick={() => { onChange({ ...editor, stickers: editor.stickers.filter((s) => s.id !== sel.id) }); setSelected(null); }} disabled={disabled}>Delete</button>
          </div>
        )}
      </div>
      <div className="space-y-5">
        <fieldset>
          <legend className="label">Theme</legend>
          <div className="flex flex-wrap gap-2">
            {FRAMES.map((f) => <button key={f.id} disabled={disabled} aria-pressed={editor.frame === f.id} onClick={() => onChange({ ...editor, frame: f.id })} className={chip(editor.frame === f.id)}>{f.label}</button>)}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2"><span className="label">Caption</span><input className="field" {...field("caption", 60)} /></label>
          <label className="block"><span className="label">Names</span><input className="field" placeholder="Ria, Migs & Ana" {...field("names", 60)} /></label>
          <label className="block"><span className="label">Date</span><input className="field" {...field("date", 30)} /></label>
          <label className="block sm:col-span-2"><span className="label">Places <span className="font-normal text-ink-soft">(optional)</span></span><input className="field" placeholder="Manila ♡ Cebu ♡ Davao" {...field("place", 60)} /></label>
        </div>

        <fieldset>
          <legend className="label">Font</legend>
          <div className="flex flex-wrap gap-2">
            {FONTS_LIST.map((f) => (
              <button key={f.id} disabled={disabled} aria-pressed={editor.font === f.id} onClick={() => onChange({ ...editor, font: f.id })}
                className={chip(editor.font === f.id)} style={{ fontFamily: fontFamily(f.id) }}>{f.label}</button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Text color</legend>
          <div className="flex flex-wrap gap-2">
            {TEXT_COLORS.map((c) => (
              <button key={c || "auto"} disabled={disabled} aria-pressed={editor.textColor === c} aria-label={c ? `Text color ${c}` : "Theme color"}
                onClick={() => onChange({ ...editor, textColor: c })}
                className={`grid h-10 min-w-10 place-items-center rounded-full border-2 px-2 text-xs font-semibold ${editor.textColor === c ? "border-cherry ring-2 ring-cherry/40" : "border-rose"}`}
                style={{ background: c || "linear-gradient(135deg,#fff,#fbe1da)" }}>{c ? "" : "Auto"}</button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="label">Stickers</legend>
          <div className="mb-2 flex flex-wrap gap-1" role="tablist" aria-label="Sticker packs">
            {[...STICKER_PACKS.map((p) => ({ id: p.id, label: p.label })), { id: "text", label: "Text" }].map((p) => (
              <button key={p.id} role="tab" aria-selected={pack === p.id} onClick={() => setPack(p.id)}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${pack === p.id ? "bg-burgundy text-cream" : "bg-white"}`}>{p.label}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {pack === "text"
              ? LABELS.map((t, i) => (
                <button key={t} disabled={disabled} className="rounded-full px-3 py-2 text-sm font-bold text-white shadow-sm" style={{ background: LABEL_COLORS[i % LABEL_COLORS.length] }}
                  onClick={() => addSticker({ kind: "label", text: t, size: 0.12, color: LABEL_COLORS[i % LABEL_COLORS.length] })}>{t}</button>
              ))
              : STICKER_PACKS.find((p) => p.id === pack)!.items.map((s) => (
                <button key={s} disabled={disabled} aria-label={`Add sticker ${s}`} className="grid h-11 w-11 place-items-center rounded-xl bg-white text-2xl hover:bg-blush"
                  onClick={() => addSticker({ kind: "emoji", text: s, size: 0.09 })}>{s}</button>
              ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          <button className={`btn !min-h-11 ${tool === "draw" ? "btn-primary" : "btn-secondary"}`} aria-pressed={tool === "draw"} onClick={() => setTool(tool === "draw" ? "move" : "draw")} disabled={disabled}>
            {tool === "draw" ? "Drawing — tap to stop" : "✏️ Draw"}
          </button>
          {tool === "draw" && INKS.map((c) => (
            <button key={c} aria-label={`Ink ${c}`} aria-pressed={ink === c} onClick={() => setInk(c)} className={`h-9 w-9 rounded-full border-2 ${ink === c ? "border-burgundy" : "border-rose"}`} style={{ background: c }} />
          ))}
          <button className="btn btn-secondary !min-h-11" onClick={onUndo} disabled={!canUndo || disabled}>Undo</button>
          {(editor.doodles.length > 0 || editor.stickers.length > 0) && (
            <button className="btn btn-ghost !min-h-11 rounded-full text-sm" disabled={disabled} onClick={() => { onChange({ ...editor, doodles: [], stickers: [] }); setSelected(null); }}>Clear decorations</button>
          )}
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
                <button className="btn btn-secondary !min-h-10 !px-3 !py-1 text-sm" onClick={() => onRetake(shotIdx)} disabled={disabled || !canRetake}>Retake</button>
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
    c.height = 64; c.width = Math.round((64 * canvas.width) / canvas.height);
    c.getContext("2d")!.drawImage(canvas, 0, 0, c.width, c.height);
  }, [canvas]);
  return <canvas ref={ref} className="h-10 w-auto rounded" aria-hidden />;
}
