"use client";
import Link from "next/link";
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
            <Link href="/dashboard" className="btn btn-secondary !min-h-11 !py-2">My booth</Link>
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
