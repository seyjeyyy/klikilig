import type { Metadata } from "next";
import { Suspense } from "react";
import { BoothRoute } from "./BoothRoute";

export const metadata: Metadata = { title: "Booth", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function Page() {
  return <Suspense fallback={<p role="status" className="p-10 text-center">Opening your booth…</p>}><BoothRoute /></Suspense>;
}
