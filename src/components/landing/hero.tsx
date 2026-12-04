import { Suspense } from "react";
import GradientField from "@/components/landing/gradient-field";
import GuillocheArt from "@/components/landing/guilloche-art";
import HeroCta from "@/components/landing/hero-cta";
import HeroProofCard, { HeroProofSkeleton } from "@/components/landing/hero-proof-card";

/**
 * Full-width dusk mineral-teal landing hero inside the shared warm-stone
 * plate grammar: one cohesive living WebGL gradient plate with crisp light
 * typography on the left and the animated guilloche rosette framing the live
 * Brave Earth account card on the right.
 *
 * Same family as hypercerts.org v2 (stone canvas, 22px plates, Instrument
 * Sans + Geist Mono), distinct composition and role: a single deep teal
 * product showcase rather than hypercerts.org's white-left / meadow-right
 * protocol split.
 */
export default function Hero() {
  return (
    <section className="lp-frame lp-hero" aria-labelledby="lp-hero-title">
      <div className="lp-panel lp-grain lp-hero__plate">
        <GradientField preset="certified" seed={17} speed={0.85} />
        <div className="lp-hero__scrim" aria-hidden="true" />
        <div className="lp-hero__art">
          <GuillocheArt />
        </div>

        <div className="lp-panel-pad lp-hero__inner">
          <div className="lp-hero__copy">
            <p className="lp-label lp-rise lp-hero__eyebrow">
              <span className="lp-hero__eyebrow-dot" aria-hidden />
              Built on AT Protocol
            </p>

            <div className="lp-hero__main">
              <h1 id="lp-hero-title" className="lp-hero__title lp-rise">
                One account.
                <br />
                Your work.
                <br />
                <span className="lp-hero__title-soft">Recognized everywhere</span>
              </h1>

              <p className="lp-lead lp-rise lp-hero__subline">
                Personal and organization accounts for your projects, funding history, and
                endorsements, synced across Ma Earth, GainForest, and Simocracy, and shareable
                anywhere.
              </p>

              <div className="lp-rise lp-hero__cta-wrap">
                <HeroCta tone="dark" />
                <p className="lp-hero__recognition">
                  Free for individuals and organizations. Already used Ma Earth, GainForest, or
                  Simocracy? Sign in with the same email or Google to view your record, or use
                  Bluesky.
                </p>
              </div>
            </div>
          </div>

          <div className="lp-hero__stage">
            <Suspense fallback={<HeroProofSkeleton />}>
              <HeroProofCard />
            </Suspense>
          </div>
        </div>
      </div>
    </section>
  );
}
