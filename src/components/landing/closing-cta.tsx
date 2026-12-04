import GuillocheArt from "@/components/landing/guilloche-art";
import HeroCta from "@/components/landing/hero-cta";

/**
 * Closing beat — reprises the hero's invitation above the site footer with
 * the frameless morphing guilloché plate fanning around the bottom-left corner.
 */
export default function ClosingCta() {
  return (
    <section className="lp-section lp-section--tint lp-closing" aria-labelledby="lp-closing-title">
      <div className="lp-closing__art">
        <GuillocheArt idPrefix="lpgc" flat frame={false} />
      </div>
      <div className="lp-section__inner lp-closing__inner">
        <h2 id="lp-closing-title" className="lp-h2 lp-closing__title">
          Bring your record with you
        </h2>
        <p className="lp-closing__sub">
          Free for individuals and organizations. Ready in under a minute.
        </p>
        <HeroCta />
      </div>
    </section>
  );
}
