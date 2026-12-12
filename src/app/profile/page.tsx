import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { Profile } from "./Profile";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };

export default function ProfilePage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-5xl px-4 pb-16 pt-4">
        <Profile />
      </main>
    </>
  );
}
