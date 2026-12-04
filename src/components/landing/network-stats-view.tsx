import { IntentLink } from "@/components/intent-link";
import LpArrow from "@/components/landing/lp-arrow";

export type StatItem = {
  key: string;
  label: string;
  href?: string;
  accent?: "pine" | "terracotta" | "ochre" | "indigo";
  value: number | null;
  capped: boolean;
};

const FORMATTER = new Intl.NumberFormat("en-US");

/**
 * Compact architectural register bar showing live public counts across the
 * network. Cells with a direct directory view link into Explore; summary
 * metrics without a dedicated filter stay static rather than misdirecting.
 */
export default function NetworkStatsView({ items }: { items: StatItem[] }) {
  return (
    <section id="network-stats" className="lp-section lp-stats" aria-labelledby="lp-stats-title">
      <div className="lp-section__inner">
        <header className="lp-stats__bar">
          <div className="lp-stats__heading">
            <span className="lp-dot lp-dot--pine" aria-hidden />
            <h2 id="lp-stats-title" className="lp-eyebrow lp-stats__eyebrow">
              Live network · Public records today
            </h2>
          </div>
          <IntentLink href="/explore" className="lp-link">
            Browse directory <LpArrow />
          </IntentLink>
        </header>
        <ul className="lp-stats__row">
          {items.map((item) => {
            const inner = (
              <>
                <span className="lp-stats__value" data-loading={item.value === null || undefined}>
                  {item.value === null
                    ? "—"
                    : `${FORMATTER.format(item.value)}${item.capped ? "+" : ""}`}
                </span>
                <span className="lp-stats__label">
                  {item.accent ? (
                    <span className={`lp-dot lp-dot--${item.accent}`} aria-hidden />
                  ) : null}
                  {item.label}
                  {item.href ? <LpArrow className="lp-stats__arrow" /> : null}
                </span>
              </>
            );
            return (
              <li key={item.key} className="lp-stats__cell">
                {item.href ? (
                  <IntentLink href={item.href} className="lp-stats__link">
                    {inner}
                  </IntentLink>
                ) : (
                  <div className="lp-stats__link lp-stats__link--static">{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
