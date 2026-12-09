import Link from "next/link";
import { LandingHero } from "@/components/LandingHero";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

const STEPS = [
  { n: "1", title: "Invite your people", body: "Create a private room for 2 to 5 people and send one link through Messenger, WhatsApp, SMS — wherever you talk." },
  { n: "2", title: "Take your photos", body: "Everyone’s camera side by side. Tap Ready, count down together, and pose as one group shot." },
  { n: "3", title: "Turn it over", body: "Each of you writes a secret note. Flip the postcard together to read what everyone wrote." },
];

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <LandingHero />
        <section id="how" aria-labelledby="how-title" className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
          <h2 id="how-title" className="text-3xl text-burgundy sm:text-4xl">How it works</h2>
          <ol className="mt-6 grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.n} className="card relative p-6">
                <span className="font-serif text-4xl text-cherry" aria-hidden>{s.n}</span>
                <h3 className="mt-2 text-2xl text-burgundy">{s.title}</h3>
                <p className="mt-2 text-ink-soft">{s.body}</p>
                {i < 2 && <span className="absolute -right-3 top-1/2 hidden text-2xl text-rose md:block" aria-hidden>→</span>}
              </li>
            ))}
          </ol>
          <p className="mt-6 text-ink-soft">
            Your photos stay between your two devices. <Link href="/how-it-works" className="font-semibold text-cherry underline underline-offset-4">Read the details</Link>
          </p>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
