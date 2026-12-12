import type { Metadata, Viewport } from "next";
import { Bebas_Neue, Caveat, DM_Sans, DM_Serif_Text, Fredoka, Pacifico, Space_Mono } from "next/font/google";
import { AuthFragmentHandler } from "@/components/AuthFragmentHandler";
import { siteOrigin } from "@/lib/env";
import "./globals.css";

const serif = DM_Serif_Text({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-dm-serif", display: "swap" });
const sans = DM_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-dm-sans", display: "swap" });
const hand = Caveat({ subsets: ["latin", "latin-ext"], variable: "--font-caveat", display: "swap" });
// Strip-editor fonts (all SIL Open Font License).
const script = Pacifico({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-pacifico", display: "swap" });
const display = Bebas_Neue({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-bebas", display: "swap" });
const round = Fredoka({ subsets: ["latin", "latin-ext"], variable: "--font-fredoka", display: "swap" });
const mono = Space_Mono({ weight: ["400", "700"], subsets: ["latin", "latin-ext"], variable: "--font-space-mono", display: "swap" });

const siteUrl = siteOrigin();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "Klikilig — Magkalayo man, isang klik lang.", template: "%s · Klikilig" },
  description: "A private online photo booth for 2 to 5 people in different places.",
  openGraph: {
    title: "Klikilig",
    description: "You’re invited to a private photo booth.",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "Klikilig", description: "You’re invited to a private photo booth." },
  robots: { index: true, follow: true },
  // Google Search Console ownership (public value), needed to verify the Google sign-in branding.
  verification: { google: "W_qd0t40CUnP-VnjubEWigSMw0V2Hc4Z_3ydbb1efm0" },
};

export const viewport: Viewport = { themeColor: "#FFF8EF", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: browser extensions (e.g. screen recorders) add attributes to <html> before React loads.
    <html lang="en" className={`${serif.variable} ${sans.variable} ${hand.variable} ${script.variable} ${display.variable} ${round.variable} ${mono.variable}`} suppressHydrationWarning>
      <body className="paper antialiased">
        <AuthFragmentHandler />
        {/* Apply the "reduce motion" device preference before paint. */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(JSON.parse(localStorage.getItem("kl_prefs")||"{}").reduceMotion)document.documentElement.classList.add("reduce-motion")}catch(e){}` }} />
        {children}
      </body>
    </html>
  );
}
