import type { Metadata, Viewport } from "next";
import { Caveat, DM_Sans, DM_Serif_Text } from "next/font/google";
import { AuthFragmentHandler } from "@/components/AuthFragmentHandler";
import "./globals.css";

const serif = DM_Serif_Text({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-dm-serif", display: "swap" });
const sans = DM_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-dm-sans", display: "swap" });
const hand = Caveat({ subsets: ["latin", "latin-ext"], variable: "--font-caveat", display: "swap" });

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "Klikilig — Magkalayo man, isang klik lang.", template: "%s · Klikilig" },
  description: "A private online photo booth for two people in different places.",
  openGraph: {
    title: "Klikilig",
    description: "You’re invited to a private photo booth.",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "Klikilig", description: "You’re invited to a private photo booth." },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = { themeColor: "#FFF8EF", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: browser extensions (e.g. screen recorders) add attributes to <html> before React loads.
    <html lang="en" className={`${serif.variable} ${sans.variable} ${hand.variable}`} suppressHydrationWarning>
      <body className="paper antialiased">
        <AuthFragmentHandler />
        {children}
      </body>
    </html>
  );
}
