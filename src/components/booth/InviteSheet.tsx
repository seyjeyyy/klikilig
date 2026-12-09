"use client";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { PRODUCT, siteOrigin } from "@/lib/env";
import { friendlyError } from "@/lib/errors";
import { inviteUrl, recallInviteToken, rememberInviteToken } from "@/lib/invite-store";
import { getBrowserSupabase } from "@/lib/supabase/client";

type Props = { open: boolean; onClose: () => void; roomId: string; memberCount: number; maxMembers: number; expiresAt: string | null; onRotated?: () => void };

export function InviteSheet({ open, onClose, roomId, memberCount, maxMembers, expiresAt, onRotated }: Props) {
  const full = memberCount >= maxMembers;
  const group = maxMembers > 2;
  const spots = Math.max(0, maxMembers - memberCount);
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads device-local storage on open
    if (open) setToken(recallInviteToken(roomId));
  }, [open, roomId]);

  const url = token ? inviteUrl(siteOrigin(), token) : null;
  const message = url ? `${PRODUCT.inviteMessage}\n${url}` : "";

  const flash = (s: string) => { setStatus(s); setTimeout(() => setStatus((c) => (c === s ? null : c)), 3000); };

  const copy = async (text: string, okText: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("no clipboard");
      await navigator.clipboard.writeText(text);
      flash(okText); // only after the clipboard call succeeded
    } catch {
      setManual(true);
      setStatus("Couldn’t copy automatically — press and hold the link below to copy it.");
      setTimeout(() => inputRef.current?.select(), 50);
    }
  };

  const share = async () => {
    if (!url) return;
    if (!navigator.share) { await copy(message, "Message and link copied"); return; }
    try {
      // The link goes in `url` only, so it appears exactly once.
      await navigator.share({ title: "Klikilig", text: PRODUCT.inviteMessage, url });
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return; // user cancelled: no error
      await copy(message, "Message and link copied");
    }
  };

  const showQr = async () => {
    if (!url) return;
    if (qr) { setQr(null); return; }
    setQr(await QRCode.toDataURL(url, { margin: 4, width: 320, errorCorrectionLevel: "M", color: { dark: "#2a0f14", light: "#ffffff" } }));
  };

  const replace = async () => {
    setBusy(true); setError(null);
    const { data, error } = await getBrowserSupabase().rpc("rotate_invite", { p_room: roomId });
    setBusy(false);
    setConfirmReplace(false);
    if (error) { setError(friendlyError(error)); return; }
    rememberInviteToken(roomId, data as string);
    setToken(data as string);
    setQr(null);
    flash("New link ready. The old one no longer works.");
    onRotated?.();
  };

  return (
    <Dialog open={open} onClose={onClose} title={group ? "Invite your group" : "Invite your person"} labelledBy="invite-title">
      {full ? (
        <p role="status" className="rounded-2xl bg-blush p-4 font-semibold">{group ? `The booth is full ♡ All ${maxMembers} of you are in.` : "Your partner joined ♡ You’re both in the booth."}</p>
      ) : (
        <>
          <p className="text-ink-soft">Send this private link. {group ? `Everyone can use the same link — ${spots} ${spots === 1 ? "spot" : "spots"} left (${memberCount} of ${maxMembers} here)` : "It works for one person"}{expiresAt ? `, until ${new Date(expiresAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""}.</p>
          {error && <p role="alert" className="error-text mt-3">{error}</p>}
          {url ? (
            <div className="mt-4 grid gap-2">
              <button className="btn btn-primary" onClick={share}>Share invitation</button>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn btn-secondary" onClick={() => copy(url, "Link copied")}>Copy link</button>
                <button className="btn btn-secondary" onClick={() => copy(message, "Message and link copied")}>Copy message + link</button>
              </div>
              <button className="btn btn-secondary" onClick={showQr} aria-expanded={!!qr}>{qr ? "Hide QR" : "Show QR"}</button>
              {qr && <img src={qr} alt="QR code for your invitation link" className="mx-auto mt-2 w-60 rounded-xl border border-rose bg-white" />}
              {manual && (
                <div className="mt-2">
                  <label htmlFor="manual-link" className="label">Your invitation link</label>
                  <input id="manual-link" ref={inputRef} readOnly value={url} className="field text-sm" onFocus={(e) => e.currentTarget.select()} />
                </div>
              )}
              <p role="status" aria-live="polite" className="min-h-6 text-center text-sm font-semibold text-emerald-800">{status}</p>
              <p className="text-center text-sm text-ink-soft">{group ? "Waiting for people to join…" : "Waiting for your partner…"} Sharing doesn’t mean they’ve joined — we’ll tell you when they do.</p>
              <button className="btn btn-ghost mt-2 rounded-full text-sm text-ink-soft" onClick={() => setConfirmReplace(true)}>Replace link</button>
            </div>
          ) : (
            <div className="mt-4 rounded-2xl border border-rose bg-white p-4">
              <p className="font-semibold">This device doesn’t have your original link.</p>
              <p className="mt-1 text-sm text-ink-soft">For privacy we only keep a fingerprint of it. If you already sent it, it still works. Or create a new one — the old one will stop working.</p>
              <button className="btn btn-primary mt-3 w-full" onClick={() => setConfirmReplace(true)}>Create replacement link</button>
            </div>
          )}
          {confirmReplace && (
            <div role="alertdialog" aria-labelledby="replace-title" className="mt-4 rounded-2xl border border-cherry/50 bg-blush p-4">
              <p id="replace-title" className="font-semibold">Replace the link?</p>
              <p className="mt-1 text-sm">The previous link will stop working immediately. Anyone who already joined stays in. People you sent it to but who haven’t joined will need the new one.</p>
              <div className="mt-3 flex gap-2">
                <button className="btn btn-primary flex-1" onClick={replace} disabled={busy}>{busy ? "Replacing…" : "Replace link"}</button>
                <button className="btn btn-secondary flex-1" onClick={() => setConfirmReplace(false)}>Cancel</button>
              </div>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
