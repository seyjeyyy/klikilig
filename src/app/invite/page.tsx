import type { Metadata } from "next";
import { Suspense } from "react";
import { InviteEntry } from "./InviteEntry";

// Generic preview only: no names, room titles, modes or photos.
export const metadata: Metadata = {
  title: "You’re invited",
  description: "You’re invited to a private photo booth.",
  openGraph: {
    title: "Klikilig", description: "You’re invited to a private photo booth.",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Klikilig — You’re invited to a private photo booth." }],
  },
  twitter: { card: "summary_large_image", title: "Klikilig", description: "You’re invited to a private photo booth.", images: ["/opengraph-image"] },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Page() {
  return <Suspense><InviteEntry /></Suspense>;
}
