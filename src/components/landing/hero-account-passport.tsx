// Landing page hero: the account card linked to the apps that share it.

import { ArrowUpRight } from "@hypercerts-org/ui-react/icons";
import Image from "next/image";
import { APPS } from "@/lib/apps";

const HERO_APPS = APPS.filter((app) => app.featuredOnLanding);

const DATA_PILLS = [
  { label: "Projects", dot: "pine" },
  { label: "Funding receipts", dot: "terracotta" },
  { label: "Endorsements", dot: "ochre" },
  { label: "Badges", dot: "indigo" },
] as const;

/**
 * Hero visual: a translucent Certified account passport above dashed connectors
 * leading into Ma Earth, GainForest, and Simocracy tiles, showing "One account.
 * Your data." at a glance without spotlighting one org.
 */
export default function HeroAccountPassport() {
  return (
    <aside className="lp-passport-wrap lp-rise" aria-label="One Certified account across apps">
      <div className="lp-passport">
        <div className="lp-passport__top">
          <span className="lp-passport__badge">
            <span className="lp-passport__badge-dot" aria-hidden />
            Your Certified account
          </span>
          <span className="lp-passport__dots" aria-hidden>
            <span className="lp-dot lp-dot--pine" />
            <span className="lp-dot lp-dot--terracotta" />
            <span className="lp-dot lp-dot--ochre" />
            <span className="lp-dot lp-dot--indigo" />
          </span>
        </div>

        <div className="lp-passport__identity">
          <p className="lp-passport__handle" dir="ltr">
            <span className="lp-passport__slug">your-org</span>
            <span className="lp-passport__domain">.certified.one</span>
          </p>
          <p className="lp-passport__meta">
            Portable AT Protocol identity · bring your own domain anytime
          </p>
        </div>

        <ul className="lp-passport__chips" aria-label="Records stored in your account">
          {DATA_PILLS.map((pill) => (
            <li key={pill.label} className="lp-passport__chip">
              <span className={`lp-dot lp-dot--${pill.dot}`} aria-hidden />
              {pill.label}
            </li>
          ))}
        </ul>
      </div>

      <svg className="lp-passport__lines" viewBox="0 0 540 44" fill="none" aria-hidden="true">
        <path
          d="M270 0 L270 42 M270 20 L90 20 L90 42 M270 20 L450 20 L450 42"
          stroke="rgba(153, 246, 228, 0.5)"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <circle cx="90" cy="40" r="3.5" fill="#5eead4" />
        <circle cx="270" cy="40" r="3.5" fill="#5eead4" />
        <circle cx="450" cy="40" r="3.5" fill="#5eead4" />
      </svg>

      <div className="lp-passport__apps">
        {HERO_APPS.map((app) => (
          <a
            key={app.name}
            href={app.url}
            target="_blank"
            rel="noopener noreferrer"
            className="lp-passport__app"
          >
            <div className="lp-passport__app-top">
              <Image
                src={app.logo}
                alt=""
                width={20}
                height={20}
                className="lp-passport__app-logo"
              />
              <ArrowUpRight
                size={13}
                strokeWidth={1.65}
                className="lp-passport__app-ext"
                aria-hidden
              />
            </div>
            <span className="lp-passport__app-name">{app.name}</span>
            <span className="lp-passport__app-cat">{app.category}</span>
            <span className="lp-passport__app-sync">
              <span className="lp-passport__sync-dot" aria-hidden />
              Signed in
            </span>
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        ))}
      </div>
    </aside>
  );
}
