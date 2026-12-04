import { Suspense } from "react";
import GradientField from "@/components/landing/gradient-field";
import GuillocheArt from "@/components/landing/guilloche-art";
import HeroCta from "@/components/landing/hero-cta";
import HeroProofCard, { HeroProofSkeleton } from "@/components/landing/hero-proof-card";

/**
 * Split two-plate landing hero mirroring hypercerts.org v2: a crisp white
 * statement plate on the left (7 cols) beside a living dusk mineral-teal
 * WebGL gradient plate on the right (5 cols) holding the animated guilloche
 * rosette and the live Brave Earth project record card.
 */
export default function Hero() {
  return (
    <section className="lp-frame lp-hero" aria-labelledby="lp-hero-title">
      <div className="lp-hero__grid">
        <div className="lp-panel lp-panel-pad lp-hero__statement">
          <p className="lp-label lp-rise lp-hero__eyebrow">
            <span className="lp-accent-dot" aria-hidden />
            Built on AT Protocol
          </p>

          <div className="lp-hero__main">
            <h1 id="lp-hero-title" className="lp-hero__title lp-rise">
              One account.
              <br />
              Your work.
              <br />
              <span className="lp-text-living">Recognized everywhere</span>
            </h1>

            <p className="lp-lead lp-rise lp-hero__subline">
              Personal and organization accounts for your projects, funding history, and
              endorsements, synced across Ma Earth, GainForest, and Simocracy, and shareable
              anywhere.
            </p>

            <div className="lp-rise lp-hero__cta-wrap">
              <HeroCta tone="light" />
              <p className="lp-hero__recognition">
                Free for individuals and organizations. Already used Ma Earth, GainForest, or
                Simocracy? Sign in with the same email or Google to view your record, or use
                Bluesky.
              </p>
            </div>
          </div>
        </div>

        <div className="lp-panel lp-grain lp-hero__stage">
          <GradientField preset="certified" seed={17} speed={0.85} />
          <div className="lp-hero__scrim" aria-hidden="true" />
          <div className="lp-hero__art">
            <GuillocheArt />
          </div>
          <div className="lp-hero__stage-inner">
            <Suspense fallback={<HeroProofSkeleton />}>
              <HeroProofCard />
            </Suspense>
            <p className="lp-mono lp-hero__caption">
              One record. Multiple authors. Any app can read it.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
