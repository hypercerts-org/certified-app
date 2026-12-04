import { Suspense } from "react";
import GuillocheArt from "@/components/landing/guilloche-art";
import HeroCta from "@/components/landing/hero-cta";
import HeroProofCard, { HeroProofSkeleton } from "@/components/landing/hero-proof-card";

/**
 * Landing hero. Asymmetric two-column composition: copy on the left, the live
 * record card floating over the guilloché rosette on the right. Below 1100px
 * the proof card stacks below the copy so the buttons stay on the first screen.
 */
export default function Hero() {
  return (
    <section className="lp-hero" aria-labelledby="lp-hero-title">
      <div className="lp-hero__art">
        <GuillocheArt />
      </div>
      <div className="lp-section__inner lp-hero__inner">
        <div className="lp-hero__copy">
          <span className="lp-eyebrow lp-hero__reveal">Certified · Open impact accounts</span>
          <h1 id="lp-hero-title" className="lp-hero__title lp-hero__reveal">
            One account.
            <br />
            Your work.
            <br />
            <span className="lp-hero__line">Recognized everywhere.</span>
          </h1>
          <p className="lp-hero__subline lp-hero__reveal">
            Personal and organization accounts for your projects, funding history, and endorsements
            — synced across Ma Earth, GainForest, and Silvi — and shareable anywhere.
          </p>
          <div className="lp-hero__reveal">
            <HeroCta />
            <p className="lp-hero__recognition">
              Free for individuals and organizations. Already used Ma Earth, GainForest, or Silvi?
              Sign in with the same email or Google to view your record — or use Bluesky.
            </p>
          </div>
        </div>
        <Suspense fallback={<HeroProofSkeleton />}>
          <HeroProofCard />
        </Suspense>
      </div>
    </section>
  );
}
