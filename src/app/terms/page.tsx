import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = { title: "Terms", description: "The simple rules for using Klikilig." };

const TERMS: [string, string][] = [
  ["Using Klikilig", "Klikilig is a private photo booth for small groups. You need an account to create or join a room, and you are responsible for activity on your account."],
  ["Be kind and get consent", "Only invite people who want to be in the booth. Do not take, share or keep photos of anyone without their permission, and do not use Klikilig to harass, threaten or exploit anyone."],
  ["Adult private mode", "Adult private mode is only for two consenting adults who have both confirmed their age. Never include anyone under 18."],
  ["Your photos", "Photos and strips you make are yours. Because they live on your devices, keeping copies safe is up to you; we can't recover a strip that was never saved."],
  ["Blocking and reports", "You can block or report anyone in a room. We may suspend accounts that break these rules."],
  ["No guarantees", "Klikilig is provided as is. Connections between devices can fail, and rooms end after 24 hours. We are not responsible for what others do with screenshots or recordings."],
  ["Changes", "We may update these terms. If you keep using Klikilig after an update, the new terms apply."],
];

export default function Terms() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-3xl px-4 pb-20 pt-6 sm:px-6">
        <h1 className="text-4xl text-burgundy sm:text-5xl">Terms</h1>
        <p className="mt-3 text-ink-soft">Last updated December 10, 2026.</p>
        <ol className="mt-8 space-y-4">
          {TERMS.map(([h, t], i) => (
            <li key={h} className="card p-6"><h2 className="text-2xl">{i + 1} · {h}</h2><p className="mt-2 text-ink-soft">{t}</p></li>
          ))}
        </ol>
      </main>
      <SiteFooter />
    </>
  );
}
