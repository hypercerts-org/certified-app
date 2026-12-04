import { ArrowUpRight } from "lucide-react";
import Image from "next/image";
import { IntentLink } from "@/components/intent-link";
import LpArrow from "@/components/landing/lp-arrow";
import { APPS } from "@/lib/apps";

const LANDING_APPS = APPS.filter((app) => app.featuredOnLanding);

/**
 * Connected apps strip placed directly below the hero so visitors arriving
 * from Ma Earth, GainForest, or Simocracy see familiar logos immediately.
 */
export default function PartnerApps() {
  return (
    <section
      id="partner-apps"
      className="lp-section lp-section--tint"
      aria-labelledby="lp-apps-title"
    >
      <div className="lp-section__inner">
        <header className="lp-section__header lp-section__header--row">
          <div>
            <span className="lp-eyebrow">Connected apps</span>
            <h2 id="lp-apps-title" className="lp-h2">
              Where your account works today
            </h2>
          </div>
          <IntentLink href="/apps" className="lp-link">
            View all apps <LpArrow />
          </IntentLink>
        </header>
        <div className="lp-apps lp-apps--three">
          {LANDING_APPS.map((app) => (
            <a
              key={app.name}
              href={app.url}
              target="_blank"
              rel="noopener noreferrer"
              className="lp-apps__cell"
            >
              <div className="lp-apps__top">
                <span className="lp-apps__logo-frame">
                  <Image src={app.logo} alt="" width={30} height={30} className="lp-apps__logo" />
                </span>
                <span className="lp-apps__tag">
                  <span className={`lp-dot lp-dot--${app.accent}`} aria-hidden />
                  {app.category}
                </span>
              </div>
              <span className="lp-apps__name">
                {app.name}
                <ArrowUpRight size={13} strokeWidth={1.75} className="lp-apps__ext" aria-hidden />
              </span>
              <span className="lp-apps__desc">{app.tagline}</span>
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          ))}
        </div>
        <p className="lp-apps__recruit">
          Also working with Silvi, Good Market, and Restor. Or use Certified on its own as a
          shareable public record.
        </p>
      </div>
    </section>
  );
}
