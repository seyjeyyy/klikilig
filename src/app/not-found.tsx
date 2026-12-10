import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { Heart } from "@/components/Shapes";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto flex min-h-[60dvh] max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
        <div className="relative mb-6 grid h-28 w-24 rotate-[-6deg] place-items-center rounded-xl border-4 border-ivory bg-blush shadow-lg">
          <Heart className="h-10 w-10 text-cherry" />
          <span className="absolute -bottom-3 rounded-full bg-burgundy px-3 py-0.5 font-serif text-sm text-cream">404</span>
        </div>
        <h1 className="text-4xl text-burgundy sm:text-5xl">This page wandered off</h1>
        <p className="mt-3 text-ink-soft">The link may be mistyped, or the booth it pointed to has ended. Invitation links only work while the room is open.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/" className="btn btn-secondary">Back home</Link>
          <Link href="/create" className="btn btn-primary">Create a room</Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
