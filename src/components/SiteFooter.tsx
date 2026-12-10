import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-rose/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-ink-soft sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>Klikilig — Magkalayo man, isang klik lang.</p>
        <nav aria-label="Footer" className="flex gap-4">
          <Link href="/how-it-works" className="underline-offset-4 hover:underline">How it works</Link>
          <Link href="/strips" className="underline-offset-4 hover:underline">My Strips</Link>
          <Link href="/privacy" className="underline-offset-4 hover:underline">Privacy</Link>
          <Link href="/terms" className="underline-offset-4 hover:underline">Terms</Link>
        </nav>
      </div>
    </footer>
  );
}
