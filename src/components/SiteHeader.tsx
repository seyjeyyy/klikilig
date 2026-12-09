"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { StampMark, Wordmark } from "./Logo";
import { useUser } from "./useUser";

export function SiteHeader({ minimal = false }: { minimal?: boolean }) {
  const { loading, user } = useUser();
  return (
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
      <Link href="/" className="flex items-center gap-2 rounded-lg" aria-label="Klikilig home">
        <StampMark size={38} />
        <Wordmark />
      </Link>
      {!minimal && (
        <nav aria-label="Main" className="flex items-center gap-1 text-sm sm:gap-2 sm:text-base">
          <Link href="/how-it-works" className="btn-ghost hidden rounded-full sm:inline-flex">How it works</Link>
          {loading ? (
            <span className="h-11 w-24" aria-hidden />
          ) : user ? (
            <>
              <Link href="/dashboard" className="btn btn-secondary hidden !min-h-11 !py-2 sm:inline-flex">My booth</Link>
              <AccountMenu userId={user.id} email={user.email ?? ""} />
            </>
          ) : (
            <>
              <Link href="/login" className="btn-ghost rounded-full">Log in</Link>
              <Link href="/signup" className="btn btn-secondary !min-h-11 !py-2">Sign up</Link>
            </>
          )}
        </nav>
      )}
    </header>
  );
}

function AccountMenu({ userId, email }: { userId: string; email: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<{ name: string; avatar: string }>({ name: "", avatar: "♡" });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getBrowserSupabase().from("profiles").select("display_name, avatar").eq("id", userId).maybeSingle()
      .then(({ data }) => setProfile({ name: data?.display_name ?? "", avatar: data?.avatar || "♡" }));
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const logout = async () => {
    setOpen(false);
    await getBrowserSupabase().auth.signOut().catch(() => undefined);
    router.replace("/");
  };

  const item = "block rounded-xl px-3 py-2 text-left hover:bg-blush focus-visible:bg-blush";
  return (
    <div ref={ref} className="relative">
      <button className="flex min-h-11 items-center gap-2 rounded-full border-2 border-rose bg-white py-1 pl-1 pr-3" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="grid h-9 w-9 place-items-center rounded-full bg-blush text-xl" aria-hidden>{profile.avatar}</span>
        <span className="hidden max-w-[10rem] truncate font-semibold sm:inline">{profile.name || "Account"}</span>
        <span className="sr-only sm:hidden">Account menu</span>
        <span aria-hidden className="text-xs">▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-60 rounded-2xl border border-rose bg-ivory p-2 shadow-xl">
          <p className="truncate px-3 pb-2 pt-1 text-xs text-ink-soft">{email}</p>
          <Link role="menuitem" href="/dashboard" className={item} onClick={() => setOpen(false)}>🏠 My booth</Link>
          <Link role="menuitem" href="/create" className={item} onClick={() => setOpen(false)}>➕ Create a room</Link>
          <Link role="menuitem" href="/strips" className={item} onClick={() => setOpen(false)}>🎞️ My Strips</Link>
          <Link role="menuitem" href="/profile" className={item} onClick={() => setOpen(false)}>👤 Edit profile</Link>
          <hr className="my-1 border-rose" />
          <button role="menuitem" className={`${item} w-full font-semibold text-cherry`} onClick={() => void logout()}>Log out</button>
        </div>
      )}
    </div>
  );
}
