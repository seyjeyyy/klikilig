"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { drawSampleBack, drawSampleFront } from "@/lib/landing-art";
import { PostcardFlip3D } from "./PostcardFlip3D";
import { SampleStrip } from "./SampleArt";

export function LandingHero() {
  const [flipped, setFlipped] = useState(false);
  const [faces, setFaces] = useState<{ front: HTMLCanvasElement; back: HTMLCanvasElement } | null>(null);
  const artRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const draw = () => alive && setFaces({ front: drawSampleFront(), back: drawSampleBack() });
    // Draw immediately, then redraw once web fonts are ready so the texture uses them.
    draw();
    document.fonts?.ready.then(draw);
    return () => { alive = false; };
  }, []);

  const preview = () => {
    setFlipped((f) => !f);
    const r = artRef.current?.getBoundingClientRect();
    if (r && (r.top < 0 || r.bottom > window.innerHeight)) artRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <section className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 pb-16 pt-4 sm:px-6 md:grid-cols-[1.05fr_1fr] md:gap-10 md:pt-14">
      <div>
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-rose bg-ivory px-3 py-1 text-sm text-ink-soft">
          A private photo booth for 2 to 5
        </p>
        <h1 className="text-[clamp(2.6rem,8vw,4.6rem)] leading-[1.04] text-burgundy">
          Klikilig<span className="sr-only"> — </span>
          <span className="mt-2 block text-[0.62em] text-cherry">Magkalayo man, isang klik lang.</span>
        </h1>
        <p className="mt-5 max-w-md text-lg text-ink-soft">
          Up to 5 people in different places take photos together, then keep the same photo strip.
        </p>
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-burgundy">
          {["Free to use", "No app to install", "Photos stay on your devices"].map((t) => (
            <li key={t} className="flex items-center gap-1.5"><svg viewBox="0 0 24 24" className="h-4 w-4 text-cherry" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12l5 5 9-10" /></svg>{t}</li>
          ))}
        </ul>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <Link href="/create" className="btn btn-primary text-lg">Create a room</Link>
          <button type="button" onClick={preview} className="btn btn-secondary text-lg" aria-pressed={flipped}>
            {flipped ? "Show the front" : "Preview a postcard"}
          </button>
        </div>
      </div>

      {/* Art block reserves room below the card so the strip never overlaps the buttons or next section. */}
      <div ref={artRef} className="relative mx-auto w-full max-w-md pb-[24%] md:max-w-none">
        <PostcardFlip3D
          front={faces?.front ?? null}
          back={faces?.back ?? null}
          flipped={flipped}
          hearts
          className="w-full"
          description={flipped
            ? "Sample postcard back. Ria wrote: steal your fries and pretend I didn’t. Migs wrote: hold your hand the whole movie."
            : "Sample postcard front: Greetings from two places at once."}
        />
        { }
        <img src="/accessories/cateye.png" alt="" aria-hidden className="pointer-events-none absolute -left-4 bottom-[6%] z-20 w-[30%] -rotate-12 drop-shadow-xl motion-safe:animate-[floaty_6s_ease-in-out_infinite]" />
        <SampleStrip className={`absolute right-[3%] top-[30%] w-[25%] rotate-6 transition-all duration-700 motion-reduce:transition-none ${flipped ? "pointer-events-none translate-y-[18%] rotate-12 opacity-0" : "opacity-100"}`} />
      </div>
    </section>
  );
}
