"use client";

import { Avatar } from "@hypercerts-org/ui-react";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import { IntentLink } from "@/components/intent-link";

export type HeroAccountEntry = {
  did: string;
  shortLabel: string;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
  actorHref: string;
  projectHref: string;
  projectTitle: string;
  projectLocation: string | null;
  primaryStatValue: string | null;
  primaryStatLabel: string | null;
  primaryStatDot: "terracotta" | "pine";
  supportersValue: string | null;
  supportersLabel: string | null;
  badgesValue: string;
  badgesLabel: string;
  endorsers: readonly { did: string; name: string; href: string }[];
  alsoOn: readonly { app: string; href: string }[];
};

const AUTO_CYCLE_MS = 7000;

/**
 * Interactive multi-account deck for the /welcome hero: a frosted pill switcher
 * of live Certified organizations above a subtle stacked card deck. Gently
 * cycles through accounts when idle (pausing on hover, focus, manual selection,
 * or reduced-motion preference).
 */
export default function HeroProofDeck({ entries }: { entries: readonly HeroAccountEntry[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [lockedByUser, setLockedByUser] = useState(false);

  useEffect(() => {
    if (entries.length <= 1 || paused || lockedByUser) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % entries.length);
    }, AUTO_CYCLE_MS);
    return () => window.clearInterval(timer);
  }, [entries.length, paused, lockedByUser]);

  const active = entries[activeIndex] ?? entries[0];
  if (!active) return null;

  return (
    <aside
      className="lp-proof lp-rise"
      aria-label="Live Certified organization accounts"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      {entries.length > 1 && (
        <div className="lp-proof-tabs" role="tablist" aria-label="Choose an organization account">
          {entries.map((entry, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={entry.did}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls="lp-hero-proof-panel"
                id={`lp-hero-proof-tab-${idx}`}
                className={isSelected ? "lp-proof-tab lp-proof-tab--active" : "lp-proof-tab"}
                onClick={() => {
                  setActiveIndex(idx);
                  setLockedByUser(true);
                }}
              >
                <Avatar
                  src={entry.avatarUrl ?? undefined}
                  name={entry.name}
                  shape="square"
                  size="sm"
                  className="lp-proof-tab__avatar"
                />
                <span className="lp-proof-tab__label">{entry.shortLabel}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="lp-proof-deck">
        {entries.length > 1 && <div className="lp-proof-deck__back" aria-hidden="true" />}

        <div
          key={active.did}
          id="lp-hero-proof-panel"
          role="tabpanel"
          aria-labelledby={entries.length > 1 ? `lp-hero-proof-tab-${activeIndex}` : undefined}
          className="lp-proof__shell lp-proof__shell--swap"
        >
          <IntentLink href={active.actorHref} className="lp-proof__card">
            <div className="lp-proof__head">
              <span className="lp-proof__eyebrow">
                <span className="lp-dot lp-dot--pine" aria-hidden />
                Live account
              </span>
              <span className="lp-proof__head-right">
                <span className="lp-proof__dots" aria-hidden>
                  <span className="lp-dot lp-dot--pine" />
                  <span className="lp-dot lp-dot--terracotta" />
                  <span className="lp-dot lp-dot--ochre" />
                  <span className="lp-dot lp-dot--indigo" />
                </span>
                <span className="lp-proof__open" aria-hidden>
                  <ArrowUpRight size={15} strokeWidth={1.65} />
                </span>
              </span>
            </div>
            <div className="lp-proof__identity">
              <Avatar
                src={active.avatarUrl ?? undefined}
                name={active.name}
                shape="square"
                size="lg"
              />
              <div className="lp-proof__identity-text">
                <h2 className="lp-proof__title" dir="auto">
                  {active.name}
                </h2>
                <p className="lp-proof__handle" dir="ltr">
                  {active.handle ? `@${active.handle}` : "Organization account"}
                </p>
              </div>
            </div>
          </IntentLink>

          <IntentLink href={active.projectHref} className="lp-proof__project">
            <span className="lp-proof__strip-label">Project</span>
            <p className="lp-proof__project-title" dir="auto">
              {active.projectTitle}
            </p>
            {active.projectLocation && (
              <p className="lp-proof__sub" dir="auto">
                {active.projectLocation}
              </p>
            )}
            <dl className="lp-proof__stats">
              {active.primaryStatValue && active.primaryStatLabel && (
                <div className="lp-proof__stat">
                  <dd className="lp-proof__value">{active.primaryStatValue}</dd>
                  <dt className="lp-proof__key">
                    <span className={`lp-dot lp-dot--${active.primaryStatDot}`} aria-hidden />
                    {active.primaryStatLabel}
                  </dt>
                </div>
              )}
              {active.supportersValue && active.supportersLabel && (
                <div className="lp-proof__stat">
                  <dd className="lp-proof__value">{active.supportersValue}</dd>
                  <dt className="lp-proof__key">
                    <span className="lp-dot lp-dot--pine" aria-hidden />
                    {active.supportersLabel}
                  </dt>
                </div>
              )}
              <div className="lp-proof__stat">
                <dd className="lp-proof__value">{active.badgesValue}</dd>
                <dt className="lp-proof__key">
                  <span className="lp-dot lp-dot--indigo" aria-hidden />
                  {active.badgesLabel}
                </dt>
              </div>
            </dl>
          </IntentLink>

          <div className="lp-proof__footer">
            {active.endorsers.length > 0 && (
              <div className="lp-proof__strip">
                <span className="lp-proof__strip-label">Endorsed by</span>
                {active.endorsers.map((endorser) => (
                  <IntentLink key={endorser.did} href={endorser.href} className="lp-proof__chip">
                    <span className="lp-dot lp-dot--indigo" aria-hidden />
                    {endorser.name}
                  </IntentLink>
                ))}
              </div>
            )}
            <div className="lp-proof__strip">
              {active.alsoOn.length > 0 ? (
                <>
                  <span className="lp-proof__strip-label">Also on</span>
                  {active.alsoOn.map((item) => (
                    <a
                      key={item.app}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lp-proof__chip"
                    >
                      {item.app}
                      <ArrowUpRight size={11} strokeWidth={1.65} aria-hidden />
                      <span className="visually-hidden"> (opens in a new tab)</span>
                    </a>
                  ))}
                </>
              ) : (
                <IntentLink href="/apps" className="lp-proof__chip">
                  Connected apps
                  <ArrowUpRight size={11} strokeWidth={1.65} aria-hidden />
                </IntentLink>
              )}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
