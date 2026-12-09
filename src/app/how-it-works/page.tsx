import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = { title: "How it works" };

const FAQ = [
  ["Do we need to be in the same place?", "No. Each of you opens Klikilig on your own phone or laptop. Your cameras connect directly to each other, and both of you get the same finished strip."],
  ["Where are our photos stored?", "Your photos travel directly between your two devices. They are not uploaded to our servers. A finished strip is saved only if you tap Save to My Strips, and then only on that device."],
  ["What do I need to join?", "An account (email and password) and the invitation link from your person. Opening the link doesn’t use up the seat — only tapping Join this room does."],
  ["Is the camera required to create a room?", "No. You can create a room and send the invitation first, then turn on your camera when you’re ready."],
  ["What is the secret note?", "After your photos, each of you writes a short private note. Neither of you sees the other’s until you both agree to turn the postcard over."],
  ["Can my partner screenshot?", "Yes. Klikilig can’t stop another device from taking screenshots or recording its screen. Only share with someone you trust."],
];

export default function HowItWorks() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-3xl px-4 pb-20 pt-6 sm:px-6">
        <h1 className="text-4xl text-burgundy sm:text-5xl">How Klikilig works</h1>
        <ol className="mt-8 space-y-6">
          <li className="card p-6"><h2 className="text-2xl">1 · Invite your person</h2><p className="mt-2 text-ink-soft">Create a room, then tap Share invitation. Send it on Messenger, Instagram, WhatsApp, SMS, email — or show a QR code. The link opens a private invitation page.</p></li>
          <li className="card p-6"><h2 className="text-2xl">2 · Take your photos</h2><p className="mt-2 text-ink-soft">Turn on your cameras. Host on the left, guest on the right — always. Pick filters, add a 3D heart, both tap Ready, and the host starts the countdown. Retake any single shot.</p></li>
          <li className="card p-6"><h2 className="text-2xl">3 · Turn it over</h2><p className="mt-2 text-ink-soft">Decorate the strip together, write your secret notes, then flip the postcard together. Download the strip or the full postcard.</p></li>
        </ol>
        <h2 className="mt-12 text-3xl">Questions</h2>
        <dl className="mt-4 space-y-4">
          {FAQ.map(([q, a]) => (
            <div key={q} className="border-b border-rose/60 pb-4">
              <dt className="font-semibold">{q}</dt>
              <dd className="mt-1 text-ink-soft">{a}</dd>
            </div>
          ))}
        </dl>
        <Link href="/create" className="btn btn-primary mt-10">Create a room</Link>
      </main>
      <SiteFooter />
    </>
  );
}
