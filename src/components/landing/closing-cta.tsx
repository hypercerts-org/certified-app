// Landing page, last section: the closing invitation to sign up or explore.

import GradientField from "@/components/landing/gradient-field";
import GuillocheArt from "@/components/landing/guilloche-art";
import HeroCta from "@/components/landing/hero-cta";

/**
 * Closing plate mirroring hypercerts.org v2's Closing section: a full-width
 * deep mineral-teal WebGL gradient plate with film grain, the morphing
 * guilloche seal anchored right, and white + outline-light pill CTAs.
 */
export default function ClosingCta() {
  return (
    <section className="lp-frame lp-block" aria-labelledby="lp-closing-title">
      <div className="lp-panel lp-grain lp-closing">
        <GradientField preset="deep" seed={42} speed={0.7} />
        <div className="lp-closing__scrim" aria-hidden="true" />
        <div className="lp-closing__art">
          <GuillocheArt idPrefix="lpgc" flat frame={false} />
        </div>
        <div className="lp-panel-pad lp-closing__inner">
          <p className="lp-label lp-closing__eyebrow">Start in under a minute</p>
          <div className="lp-closing__content">
            <h2 id="lp-closing-title" className="lp-closing__title">
              Bring your record with you
            </h2>
            <p className="lp-lead lp-closing__sub">
              Free for individuals and organizations. Publish once, carry your projects, funding
              history, and endorsements across every connected app.
            </p>
            <HeroCta tone="dark" />
          </div>
        </div>
      </div>
    </section>
  );
}
