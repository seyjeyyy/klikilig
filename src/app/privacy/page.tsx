import type { Metadata } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = { title: "Privacy", description: "What Klikilig keeps, what it never uploads, and how to remove your data." };

const SECTIONS: [string, string[]][] = [
  ["The short version", [
    "Your camera video, photos, strips and secret notes go directly between the devices in your booth. They are not uploaded to or stored on our servers.",
    "We keep only what is needed to run your account and your rooms: your email, display name and avatar color, and basic room details.",
  ]],
  ["What we store", [
    "Account: your email address and password (handled by our sign-in provider, Supabase; we never see your password), display name and avatar color.",
    "Rooms: room title, layout, group size, who joined, ready status, invite links and when the room expires. Rooms end after 24 hours.",
    "Safety: blocks and reports you make, and any consent you give in adult private mode.",
  ]],
  ["What stays on your device", [
    "Photos and finished strips. A strip is saved only if you tap Save to My Strips, and then only in this browser's storage on this device.",
    "Small preferences such as your chosen filter and face accessories.",
    "Face tracking for ears, hats and glasses runs entirely on your device. No face data leaves it.",
  ]],
  ["Connections between devices", [
    "To link your cameras, devices exchange network details through our server. Video then flows directly between devices; when a direct path is not possible it may pass through a relay server, still encrypted end to end by WebRTC.",
    "The face tracking model and its code are downloaded from public content networks (jsDelivr and Google Cloud Storage), which see a normal download request.",
  ]],
  ["What others can do", [
    "Anyone in your booth can take screenshots or record their screen. Only share a booth with people you trust.",
  ]],
  ["Your choices", [
    "Edit your name and avatar, change your email or password, or sign out of every device from your Profile.",
    "Delete saved strips any time from My Strips.",
    "To delete your account and the data tied to it, contact the person who runs this Klikilig site.",
  ]],
];

export default function Privacy() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-3xl px-4 pb-20 pt-6 sm:px-6">
        <h1 className="text-4xl text-burgundy sm:text-5xl">Privacy</h1>
        <p className="mt-3 text-ink-soft">Last updated December 10, 2026. A plain-language summary of how Klikilig handles your information.</p>
        <div className="mt-8 space-y-6">
          {SECTIONS.map(([h, items]) => (
            <section key={h} className="card p-6">
              <h2 className="text-2xl">{h}</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-ink-soft">{items.map((t) => <li key={t}>{t}</li>)}</ul>
            </section>
          ))}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
