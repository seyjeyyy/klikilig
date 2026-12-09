import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { Profile } from "./Profile";

export const metadata: Metadata = { title: "Profile · Klikilig", robots: { index: false } };

export default function ProfilePage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-2xl px-4 pb-16 pt-4">
        <Profile />
      </main>
    </>
  );
}
