"use client";
import { useEffect, useRef } from "react";

/** Accessible modal built on <dialog>: focus is trapped and restored by the browser. */
export function Dialog({ open, onClose, title, children, labelledBy = "dlg-title" }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; labelledBy?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby={labelledBy}
      className="m-auto w-[min(92vw,30rem)] rounded-3xl border border-rose bg-ivory p-0 text-burgundy shadow-2xl backdrop:bg-burgundy/40">
      <div className="p-6">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={labelledBy} className="text-2xl">{title}</h2>
          <button type="button" onClick={onClose} className="btn-ghost -mr-2 -mt-1 rounded-full text-2xl leading-none" aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
