import Link from "next/link";
import { HomeStory } from "@/components/HomeStory";
import { LandingHero } from "@/components/LandingHero";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <LandingHero />
        <HomeStory />
        <section aria-label="Privacy" className="mx-auto mb-20 max-w-6xl px-4 sm:px-6">
          <div className="card flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div>
              <h2 className="text-2xl text-burgundy sm:text-3xl">Your photos stay between your devices</h2>
              <p className="mt-1 text-ink-soft">No uploads to our servers. <Link href="/how-it-works" className="font-semibold text-cherry underline underline-offset-4">Read the details</Link></p>
            </div>
            <Link href="/create" className="btn btn-primary shrink-0">Create a room</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
