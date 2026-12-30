// Landing page, section 01: the connected apps.

import { ArrowUpRight } from "@hypercerts-org/ui-react/icons";
import Image from "next/image";
import LpArrow from "@/components/landing/lp-arrow";
import { IntentLink } from "@/components/ui/intent-link";
import { APPS } from "@/lib/apps";

const LANDING_APPS = APPS.filter((app) => app.featuredOnLanding);

/**
 * Section 01: Connected apps plate placed directly below the hero so visitors
 * arriving from Ma Earth, GainForest, or Simocracy recognize their ecosystem
 * immediately.
 */
export default function PartnerApps() {
  return (
    <section id="partner-apps" className="lp-frame lp-block" aria-labelledby="lp-apps-title">
      <div className="lp-panel lp-panel-pad">
        <header className="lp-section__header lp-section__header--row">
          <div>
            <p className="lp-label lp-index">
              <span className="lp-index__num">01</span>
              <span>Connected apps</span>
            </p>
            <h2 id="lp-apps-title" className="lp-title">
              Where your account works today
            </h2>
          </div>
          <IntentLink href="/apps" className="lp-pill lp-pill--soft lp-pill--sm">
            View all apps <LpArrow />
          </IntentLink>
        </header>

        <div className="lp-apps">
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
                <span className="lp-tag">
                  <span className={`lp-dot lp-dot--${app.accent}`} aria-hidden />
                  {app.category}
                </span>
              </div>
              <span className="lp-apps__name">
                {app.name}
                <ArrowUpRight size={14} strokeWidth={1.65} className="lp-apps__ext" aria-hidden />
              </span>
              <span className="lp-apps__desc">{app.tagline}</span>
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          ))}
        </div>

        <p className="lp-apps__recruit">
          Also working with any other apps in the Atmosphere.{" "}
          <span className="lp-tone-2">Or use certified.app on its own.</span>
        </p>
      </div>
    </section>
  );
}
