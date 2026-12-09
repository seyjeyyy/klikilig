"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { SiteHeader } from "@/components/SiteHeader";
import { downloadBlob, stripsDb, type SavedStrip } from "@/lib/strips-db";

export default function StripsPage() {
  const [items, setItems] = useState<(SavedStrip & { url: string })[] | null>(null);
  const [open, setOpen] = useState<(SavedStrip & { url: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let urls: string[] = [];
    stripsDb.list().then((list) => {
      const mapped = list.map((s) => ({ ...s, url: URL.createObjectURL(s.strip) }));
      urls = mapped.map((m) => m.url);
      setItems(mapped);
    }).catch(() => { setError("This browser can’t open saved strips (storage may be disabled)."); setItems([]); });
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const remove = async (id: string) => {
    await stripsDb.remove(id);
    setItems((xs) => xs?.filter((x) => x.id !== id) ?? null);
    setOpen(null);
  };

  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-5xl px-4 pb-16 pt-4 sm:px-6">
        <h1 className="text-4xl">My Strips</h1>
        <p className="mt-1 font-semibold text-cherry">Saved on this device.</p>
        <p className="text-ink-soft">These aren’t backed up to your account. Clearing your browser data or switching devices removes them — download any you want to keep.</p>
        {error && <p role="alert" className="error-text mt-4">{error}</p>}
        {items === null ? <p role="status" className="mt-6 text-ink-soft">Loading…</p>
          : items.length === 0 ? (
            <div className="card mt-6 p-8 text-center">
              <p className="font-serif text-2xl">No strips saved here yet</p>
              <p className="mt-2 text-ink-soft">After a session, tap <strong>Save to My Strips</strong> to keep a copy on this device.</p>
              <Link href="/create" className="btn btn-primary mt-6">Create a room</Link>
            </div>
          ) : (
            <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {items.map((s) => (
                <li key={s.id}>
                  <button onClick={() => setOpen(s)} className="card block w-full overflow-hidden p-2 text-left hover:border-cherry">
                    <img src={s.url} alt={`Photo strip: ${s.title}`} className="aspect-[1/2] w-full rounded-xl bg-blush object-cover object-top" />
                    <span className="mt-2 block truncate px-1 font-semibold">{s.title}</span>
                    <span className="block px-1 text-xs text-ink-soft">{new Date(s.createdAt).toLocaleDateString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </main>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.title ?? ""}>
        {open && (
          <>
            <img src={open.url} alt={`Photo strip: ${open.title}`} className="max-h-[55dvh] w-full rounded-xl object-contain" />
            <div className="mt-4 grid gap-2">
              <button className="btn btn-primary" onClick={() => downloadBlob(open.strip, `klikilig-strip-${open.id.slice(0, 8)}.png`)}>Download photo strip</button>
              {open.postcard && <button className="btn btn-secondary" onClick={() => downloadBlob(open.postcard!, `klikilig-postcard-${open.id.slice(0, 8)}.png`)}>Download postcard</button>}
              <button className="btn btn-ghost rounded-full text-cherry" onClick={() => remove(open.id)}>Delete from this device</button>
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}
