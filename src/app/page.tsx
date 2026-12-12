import { HomeShowcase } from "@/components/HomeShowcase";
import { HomeStory } from "@/components/HomeStory";
import { LandingHero } from "@/components/LandingHero";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { ACCESSORIES } from "@/lib/booth/accessories";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <LandingHero />
        <HomeStory />
        <HomeShowcase accessoryCount={ACCESSORIES.filter((a) => a.id !== "none").length} />
      </main>
      <SiteFooter />
    </>
  );
}
