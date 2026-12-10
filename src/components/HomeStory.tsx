"use client";
import { useEffect, useRef, useState } from "react";
import BlurText from "./reactbits/BlurText";
import ShinyText from "./reactbits/ShinyText";
import { Heart, Person, Sparkle } from "./Shapes";

const STEPS = [
  { kicker: "01 · Invite", title: "Invite your people", body: "Create a private room for 2 to 5 people. One link works for everyone — send it on Messenger, WhatsApp, SMS, wherever you talk." },
  { kicker: "02 · Join", title: "Everyone shows up", body: "Each person opens the link on their own phone or laptop. Your cameras connect straight to each other, side by side in one booth." },
  { kicker: "03 · Smile", title: "Count down together", body: "Pick a filter, everyone taps Ready, and the host starts the countdown. The shutter clicks on every device at the same moment." },
  { kicker: "04 · Decorate", title: "Make it yours", body: "Choose a layout and theme, add stickers, names and the date. Everyone edits the same strip, live." },
  { kicker: "05 · Turn it over", title: "Read the secret notes", body: "Each of you writes a note on the back. Nobody sees them until everyone flips the postcard together." },
];

const PEOPLE = [
  { bg: "from-[#ffb3c1] to-[#ff7a95]" },
  { bg: "from-[#ffd6a5] to-[#ff9f68]" },
  { bg: "from-[#cdb4ff] to-[#9b7bff]" },
  { bg: "from-[#a8e6cf] to-[#56c596]" },
];

export function HomeStory() {
  const [step, setStep] = useState(0);
  const refs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) setStep(Number((e.target as HTMLElement).dataset.step)); }),
      { rootMargin: "-55% 0px -35% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <section id="how" aria-labelledby="how-title" className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
      <p className="text-sm font-semibold uppercase tracking-[.2em]"><ShinyText text="How it works" color="#b31936" shineColor="#ffc2cf" speed={3} /></p>
      <h2 id="how-title" className="mt-1 text-3xl text-burgundy sm:text-5xl">
        <BlurText text="From one link to one strip" animateBy="words" delay={120} className="flex flex-wrap" />
      </h2>

      <div className="mt-8 grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-14">
        {/* Sticky stage: changes with the step you're reading. */}
        <div className="sticky top-2 z-10 bg-cream/90 pb-2 backdrop-blur md:static md:order-2 md:bg-transparent md:backdrop-blur-none">
          <div className="md:sticky md:top-[12vh]">
            <Stage step={step} />
            <div className="mt-4 flex justify-center gap-2" aria-hidden>
              {STEPS.map((_, i) => <span key={i} className={`h-1.5 rounded-full transition-all duration-500 ${i === step ? "w-8 bg-cherry" : "w-3 bg-rose"}`} />)}
            </div>
          </div>
        </div>

        <ol className="md:order-1">
          {STEPS.map((s, i) => (
            <li key={s.title} data-step={i} ref={(el) => { refs.current[i] = el; }}
              className={`flex min-h-[46vh] flex-col justify-center py-6 transition-opacity duration-500 md:min-h-[70vh] ${i === step ? "opacity-100" : "opacity-35"}`}>
              <p className="font-[family-name:var(--font-hand)] text-2xl text-cherry">{s.kicker}</p>
              <h3 className="mt-1 text-3xl text-burgundy sm:text-4xl">{s.title}</h3>
              <p className="mt-3 max-w-md text-lg text-ink-soft">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Stage({ step }: { step: number }) {
  const ease = "transition-all duration-700 ease-[cubic-bezier(.2,.8,.2,1)]";
  const show = (on: boolean) => (on ? "opacity-100 scale-100" : "pointer-events-none opacity-0 scale-95");
  return (
    <div className="relative mx-auto aspect-[4/5] w-full max-w-[230px] sm:max-w-xs md:max-w-md overflow-hidden rounded-[32px] border-4 border-ivory bg-gradient-to-br from-blush via-[#fff1ec] to-[#ffe2d6] shadow-[0_30px_60px_-30px_rgba(67,24,32,.55)]" aria-hidden>
      <div className="absolute -left-16 -top-16 h-56 w-56 rounded-full bg-cherry/10 blur-2xl" />
      <div className="absolute -bottom-20 -right-10 h-64 w-64 rounded-full bg-[#ffb38a]/30 blur-2xl" />

      {/* 0 · invite ticket */}
      <div className={`absolute inset-0 grid place-items-center p-8 ${ease} ${show(step === 0)}`}>
        <div className="w-full rotate-[-3deg] rounded-3xl border border-rose bg-ivory p-5 shadow-xl">
          <div className="h-2 rounded-full bg-[repeating-linear-gradient(135deg,#B31936_0_10px,#FFFCF7_10px_20px)]" />
          <p className="mt-4 text-xs font-semibold uppercase tracking-widest text-cherry">Private invitation</p>
          <p className="mt-1 font-serif text-2xl">Our photo date</p>
          <p className="mt-3 truncate rounded-xl bg-blush px-3 py-2 font-mono text-xs">klikilig.vercel.app/invite#•••••</p>
          <div className="mt-4 flex -space-x-2">
            {PEOPLE.map((p, i) => (
              <span key={i} style={{ transitionDelay: `${200 + i * 120}ms` }}
                className={`grid h-10 w-10 place-items-center overflow-hidden rounded-full border-2 border-ivory bg-gradient-to-br ${p.bg} text-white/85 ${ease} ${step === 0 ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`}><Person className="mt-2 h-9 w-9" /></span>
            ))}
            <span className="grid h-10 w-10 place-items-center rounded-full border-2 border-dashed border-rose bg-ivory text-sm text-ink-soft">+1</span>
          </div>
        </div>
      </div>

      {/* 1–2 · camera grid + countdown */}
      <div className={`absolute inset-0 p-5 ${ease} ${show(step === 1 || step === 2)}`}>
        <div className="grid h-full grid-cols-2 grid-rows-2 gap-2 overflow-hidden rounded-3xl border-4 border-ivory">
          {PEOPLE.map((p, i) => (
            <div key={i} style={{ transitionDelay: `${i * 110}ms` }}
              className={`relative grid place-items-center overflow-hidden bg-gradient-to-br ${p.bg} ${ease} ${step >= 1 ? "opacity-100" : "opacity-0"} ${step === 2 ? "saturate-[1.3] sepia-[.15]" : ""}`}>
              <Person className="h-3/4 w-3/4 self-end text-white/80 drop-shadow" />
              <span className="absolute left-2 top-2 rounded-full bg-ivory/85 px-2 py-0.5 text-[10px] font-semibold">{step === 2 ? "Ready" : "Connected"}</span>
            </div>
          ))}
        </div>
        <div className={`absolute inset-0 grid place-items-center ${ease} ${step === 2 ? "opacity-100" : "opacity-0"}`}>
          <span className="grid h-28 w-28 place-items-center rounded-full bg-burgundy/80 font-serif text-7xl text-white shadow-2xl motion-safe:animate-pulse">3</span>
        </div>
      </div>

      {/* 3–4 · strip, then postcard back */}
      <div className={`absolute inset-0 grid place-items-center p-6 [perspective:1200px] ${ease} ${show(step >= 3)}`}>
        <div className={`relative h-full w-[58%] [transform-style:preserve-3d] ${ease} duration-1000 ${step === 4 ? "[transform:rotateY(180deg)]" : "rotate-[2deg]"}`}>
          <div className="absolute inset-0 flex flex-col gap-2 rounded-xl bg-[#fff6e8] p-3 shadow-2xl [backface-visibility:hidden]">
            {[0, 1, 2].map((r) => (
              <div key={r} className="grid flex-1 grid-cols-2 gap-1 overflow-hidden rounded-md">
                {[0, 1].map((c) => { const p = PEOPLE[(r + c) % PEOPLE.length]; return <div key={c} className={`grid place-items-end justify-center overflow-hidden bg-gradient-to-br ${p.bg} text-white/80`}><Person className="h-4/5 w-4/5" /></div>; })}
              </div>
            ))}
            <p className="text-center font-[family-name:var(--font-hand)] text-xl text-cherry">kilig!</p>
            <Heart className="absolute -right-3 top-6 h-9 w-9 rotate-12 text-cherry drop-shadow" />
            <Sparkle className="absolute -left-3 bottom-16 h-7 w-7 -rotate-12 text-[#f2b544] drop-shadow" />
          </div>
          <div className="absolute inset-0 flex flex-col gap-3 rounded-xl bg-ivory p-4 shadow-2xl [backface-visibility:hidden] [transform:rotateY(180deg)]">
            <p className="font-serif text-lg">Dear us,</p>
            {["Miss you na agad.", "Next time, same booth!", "Best night ever."].map((n) => (
              <p key={n} className="border-b border-dashed border-rose pb-2 font-[family-name:var(--font-hand)] text-xl leading-tight text-burgundy">{n}</p>
            ))}
            <div className="mt-auto flex items-end justify-between">
              <span className="text-xs text-ink-soft">Dec 10</span>
              <span className="grid h-10 w-8 place-items-center rounded border-2 border-dashed border-cherry text-cherry"><Heart className="h-4 w-4" /></span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
