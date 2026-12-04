/**
 * "Inside your account" — compact three-column horizontal strip of the core
 * things a Certified account holds (personal & organization profiles, projects,
 * activities & funding receipts, and endorsements & badges).
 */

const ITEMS = [
  {
    num: "01",
    title: "Personal & organization profiles",
    body: "Run your personal profile or a shared organization workspace with owners, admins, and members, so your organization's track record stays intact across staff changes and in sync across connected apps.",
    glyph: (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
        <circle cx="32" cy="32" r="22" stroke="currentColor" strokeWidth="0.9" opacity="0.28" />
        <circle
          cx="32"
          cy="32"
          r="22"
          pathLength={100}
          strokeDasharray="76 24"
          transform="rotate(-90 32 32)"
          stroke="currentColor"
          strokeWidth="1.35"
          opacity="0.9"
          strokeLinecap="round"
        />
        <circle cx="32" cy="32" r="3.5" fill="var(--accent-pine)" />
      </svg>
    ),
  },
  {
    num: "02",
    title: "Projects, activities & funding",
    body: "Publish projects and document the activities behind them, alongside funding receipts recorded by partner platforms, portable across apps and never trapped in one.",
    glyph: (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
        <rect
          x="12"
          y="38"
          width="40"
          height="12"
          rx="1"
          fill="var(--hc-surface-panel)"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeOpacity="0.24"
        />
        <rect
          x="12"
          y="31"
          width="40"
          height="12"
          rx="1"
          fill="var(--hc-surface-panel)"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeOpacity="0.34"
        />
        <rect
          x="12"
          y="24"
          width="40"
          height="12"
          rx="1"
          fill="var(--hc-surface-panel)"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeOpacity="0.48"
        />
        <rect
          x="12"
          y="17"
          width="40"
          height="12"
          rx="1"
          fill="var(--hc-surface-panel)"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeOpacity="0.9"
        />
        <circle cx="44" cy="23" r="2.75" fill="var(--accent-terracotta)" />
      </svg>
    ),
  },
  {
    num: "03",
    title: "Endorsements & badges",
    body: "Endorsements from peers and program badges from funders or evaluators, issued from their own accounts so anyone can see who stands behind your work.",
    glyph: (
      <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
        <path
          d="M 32 16 L 14 46 M 32 16 L 50 46 M 14 46 L 50 46"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeOpacity="0.32"
        />
        <circle
          cx="14"
          cy="46"
          r="10"
          fill="var(--hc-surface-panel)"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeOpacity="0.35"
        />
        <circle
          cx="50"
          cy="46"
          r="10"
          fill="var(--hc-surface-panel)"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeOpacity="0.35"
        />
        <circle
          cx="32"
          cy="16"
          r="10"
          fill="var(--hc-surface-panel)"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeOpacity="0.9"
        />
        <circle cx="32" cy="16" r="3" fill="var(--accent-indigo)" />
      </svg>
    ),
  },
];

export default function WhatLivesHere() {
  return (
    <section className="lp-section" aria-labelledby="lp-holdings-title">
      <div className="lp-section__inner">
        <header className="lp-section__header">
          <span className="lp-eyebrow">Inside your account</span>
          <h2 id="lp-holdings-title" className="lp-h2">
            What lives in your profile
          </h2>
        </header>
        <div className="lp-holdings-grid">
          {ITEMS.map((item) => (
            <div key={item.num} className="lp-holdings-card lp-item">
              <div className="lp-holdings-card__top">
                <span className="lp-item__num lp-item__num--plain">{item.num}</span>
                <div className="lp-holdings__glyph">{item.glyph}</div>
              </div>
              <h3 className="lp-item__title">{item.title}</h3>
              <p className="lp-item__body">{item.body}</p>
            </div>
          ))}
        </div>
        <p className="lp-holdings__more">
          And that is just the start. Field measurements, evaluations, curated lists, governance
          records, and new record types from connected apps attach to the same account.
        </p>
      </div>
    </section>
  );
}
