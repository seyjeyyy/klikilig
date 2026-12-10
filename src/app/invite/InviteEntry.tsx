"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "@/components/AuthShell";
import { GoogleButton } from "@/components/GoogleButton";
import { StampMark } from "@/components/Logo";
import { friendlyError } from "@/lib/errors";
import { isInAppBrowser } from "@/lib/oauth";
import { getBrowserSupabase } from "@/lib/supabase/client";

type Inspect =
  | { status: "loading" }
  | { status: "missing" | "invalid" | "expired" | "replaced" | "taken" | "full" | "ended" | "blocked" | "error" }
  | { status: "own_room" | "already_member"; room_id: string }
  | { status: "valid"; signed_in: false; expires_at: string }
  | { status: "valid"; signed_in: true; expires_at: string; host_name: string; mode: "standard" | "adult"; adult_eligible: boolean | null; member_count?: number; max_members?: number };

const TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/;


export function InviteEntry() {
  const params = useSearchParams();
  const router = useRouter();
  const [info, setInfo] = useState<Inspect>({ status: "loading" });
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [adultAck, setAdultAck] = useState(false);
  const [inApp, setInApp] = useState(false);
  const [hadFragment, setHadFragment] = useState(false);

  useEffect(() => {
    const raw = window.location.hash.slice(1);
    const token = TOKEN_RE.test(raw) ? raw : null;
    const inapp = isInAppBrowser(navigator.userAgent);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads browser-only location/user agent
    setInApp(inapp);
    setHadFragment(Boolean(token));
    fetch("/api/invite/inspect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(token ? { token } : {}), cache: "no-store" })
      .then((r) => r.json())
      .then((res: Inspect & { continuation?: boolean }) => {
        // Clear the secret from the address bar only once the continuation is safely stored,
        // and keep it in in-app browsers so "Open in browser" still carries the invitation.
        if (token && res.continuation && !inapp) history.replaceState(null, "", "/invite" + window.location.search);
        setInfo(res);
      })
      .catch(() => setInfo({ status: "error" }));
  }, []);

  const join = async () => {
    setJoining(true); setJoinError(null);
    const raw = window.location.hash.slice(1);
    const res = await fetch("/api/invite/accept", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: TOKEN_RE.test(raw) ? raw : undefined, adultAcknowledged: adultAck }),
    }).then((r) => r.json()).catch(() => ({ error: "network" }));
    if (res.roomId) {
      // Let the host know right away; the database is still the authority.
      const sb = getBrowserSupabase();
      await sb.realtime.setAuth();
      const ch = sb.channel(`room:${res.roomId}`, { config: { private: true } });
      ch.subscribe((s) => { if (s === "SUBSCRIBED") { void ch.send({ type: "broadcast", event: "poke", payload: {} }).finally(() => sb.removeChannel(ch)); } });
      router.replace(`/room/${res.roomId}`);
      return;
    }
    setJoining(false);
    setJoinError(res.error === "network" ? "We couldn’t reach Klikilig. Check your connection and try again." : friendlyError(res.error));
  };

  const verified = params.get("verified") === "1";

  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pb-10 pt-6">
      <Link href="/" className="mb-6 flex items-center gap-2 self-start" aria-label="Klikilig home">
        <StampMark size={34} /><span className="font-serif text-xl">Klikilig</span>
      </Link>

      <article className="relative overflow-hidden rounded-[28px] border border-rose bg-ivory shadow-xl">
        <div className="h-3 bg-[repeating-linear-gradient(135deg,#B31936_0_14px,#FFFCF7_14px_28px,#431820_28px_42px,#FFFCF7_42px_56px)]" aria-hidden />
        <div className="p-6">
          {verified && <Notice tone="success">Email verified. Welcome to Klikilig!</Notice>}
          {params.get("notice") === "signed-in" && <Notice>You’re signed in.</Notice>}
          <Body info={info} hadFragment={hadFragment} verified={verified} joining={joining} joinError={joinError} onJoin={join}
            adultAck={adultAck} setAdultAck={setAdultAck} router={router} />
        </div>
      </article>

      {inApp && (info.status === "valid" || info.status === "loading") && (
        <div className="mt-4 rounded-2xl border border-rose bg-white p-4 text-sm">
          <p className="font-semibold">Opening inside Messenger or Instagram?</p>
          <p className="mt-1 text-ink-soft">These in-app browsers often block the camera. Tap ⋯ and choose <strong>Open in browser</strong> (Chrome or Safari) before joining.</p>
          <button className="btn btn-secondary mt-3 w-full" onClick={() => navigator.clipboard?.writeText(window.location.href).catch(() => undefined)}>Copy this invitation link</button>
        </div>
      )}
      <p className="mt-auto pt-8 text-center text-xs text-ink-soft">Opening this page doesn’t take a spot. Only “Join this room” does.</p>
    </main>
  );
}

function Body({ info, hadFragment, verified, joining, joinError, onJoin, adultAck, setAdultAck, router }: {
  info: Inspect; hadFragment: boolean; verified: boolean; joining: boolean; joinError: string | null; onJoin: () => void;
  adultAck: boolean; setAdultAck: (v: boolean) => void; router: ReturnType<typeof useRouter>;
}) {
  switch (info.status) {
    case "loading":
      return <p role="status" className="py-8 text-center text-ink-soft">Opening your invitation…</p>;
    case "missing":
      return (
        <>
          <h1 className="text-3xl">Reopen your invitation</h1>
          <p className="mt-3 text-ink-soft">
            {verified
              ? "Your account is ready. To join, go back to the message from your person and tap the invitation link again — it still works."
              : "We couldn’t find an invitation here. Open the link your person sent you (on Messenger, WhatsApp, SMS…) on this device."}
          </p>
          <Link href="/dashboard" className="btn btn-secondary mt-6 w-full">Go to my dashboard</Link>
        </>
      );
    case "valid":
      if (!info.signed_in) {
        return (
          <>
            <p className="text-sm font-semibold uppercase tracking-widest text-cherry">Private invitation</p>
            <h1 className="mt-1 text-4xl leading-tight">Someone made you a photo booth ♡</h1>
            <p className="mt-3 text-ink-soft">Log in or create a free account to see who it’s from and join. We’ll bring you right back here.</p>
            <div className="mt-6">
              <GoogleButton intent="invite" label="Join with Google" quietInApp />
            </div>
            <div className="grid gap-3">
              <Link href="/signup?intent=invite" className="btn btn-primary">Sign up to join</Link>
              <Link href="/login?intent=invite" className="btn btn-secondary">I have an account — Log in</Link>
            </div>
            <p className="hint mt-4">Invitation valid until {new Date(info.expires_at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}.</p>
          </>
        );
      }
      return (
        <>
          <p className="text-sm font-semibold uppercase tracking-widest text-cherry">Private invitation</p>
          <h1 className="mt-1 text-4xl leading-tight">{info.host_name} invited you to a photo booth</h1>
          <p className="mt-3 text-ink-soft">
            {(info.max_members ?? 2) > 2
              ? `It’s a group booth for up to ${info.max_members} people — ${info.member_count ?? 1} already inside. You’ll see everyone’s cameras together and take a photo strip as a group.`
              : "You’ll see each other’s cameras side by side and take a photo strip together."} Your camera stays off until you turn it on.
          </p>
          {info.mode === "adult" && (
            info.adult_eligible ? (
              <div className="mt-5 rounded-2xl border border-cherry/40 bg-blush p-4 text-sm">
                <p className="font-semibold">This is an adult private session (18+).</p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>Your camera is shared only after both of you agree, and you can stop sharing anytime with one tap.</li>
                  <li>Each shot and each download needs both of your agreement.</li>
                  <li>Nothing is saved to the app or your device automatically.</li>
                  <li><strong>Your partner can still take screenshots or record their screen.</strong></li>
                </ul>
                <label className="mt-3 flex items-start gap-3">
                  <input type="checkbox" className="mt-1 h-5 w-5 accent-cherry" checked={adultAck} onChange={(e) => setAdultAck(e.target.checked)} />
                  <span>I’m an adult, I understand the above, and I choose to join this private session.</span>
                </label>
              </div>
            ) : (
              <div className="mt-5"><Notice tone="error">This is a private session that requires completed age verification. You can’t join it with this account.</Notice></div>
            )
          )}
          {joinError && <div className="mt-4"><Notice tone="error">{joinError}</Notice></div>}
          <button className="btn btn-primary mt-6 w-full text-lg" onClick={onJoin}
            disabled={joining || (info.mode === "adult" && (!info.adult_eligible || !adultAck))} aria-busy={joining}>
            {joining ? "Joining…" : "Join this room"}
          </button>
        </>
      );
    case "own_room":
      return (
        <>
          <h1 className="text-3xl">This is your own booth’s invitation</h1>
          <p className="mt-3 text-ink-soft">Send this link to the people you want in your booth — they’ll use it to join you. Opening it yourself doesn’t use it up.</p>
          <button className="btn btn-primary mt-6 w-full" onClick={() => router.push(`/room/${info.room_id}`)}>Open my booth</button>
        </>
      );
    case "already_member":
      return (
        <>
          <h1 className="text-3xl">You’re already in this booth</h1>
          <button className="btn btn-primary mt-6 w-full" onClick={() => router.push(`/room/${info.room_id}`)}>Go back to the booth</button>
        </>
      );
    default: {
      const map: Record<string, [string, string]> = {
        invalid: ["This invitation link doesn’t work", hadFragment ? "It may have been copied incompletely. Ask your person to send it again." : "Ask your person to send the link again."],
        expired: ["This invitation has expired", "Rooms last 24 hours. Ask your person to create a new room and send a fresh link."],
        replaced: ["This link was replaced", "Your person made a newer link. Ask them to send the latest one."],
        full: ["This booth is full", "Every spot is taken. Ask the host to make room or to start a new booth."],
        taken: ["Someone already joined", "This booth’s seat is taken. If that wasn’t you, ask your person to check their booth."],
        ended: ["This booth has ended", "Ask your person to create a new room."],
        blocked: ["You can’t join this booth", "This invitation isn’t available to your account."],
        error: ["We couldn’t open the invitation", "Check your connection, then reload this page."],
      };
      const [title, body] = map[info.status] ?? map.error;
      return (
        <>
          <h1 className="text-3xl">{title}</h1>
          <p className="mt-3 text-ink-soft">{body}</p>
          <Link href="/dashboard" className="btn btn-secondary mt-6 w-full">Go to my dashboard</Link>
        </>
      );
    }
  }
}
