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
 * Section 04: Live network register plate showing real public counts across
 * the Hypercerts network, styled with stone-tinted metric cells and tabular
 * numerals matching hypercerts.org v2.
 */
export default function NetworkStatsView({ items }: { items: StatItem[] }) {
  return (
    <section id="network-stats" className="lp-frame lp-block" aria-labelledby="lp-stats-title">
      <div className="lp-panel lp-panel-pad lp-stats">
        <header className="lp-stats__bar">
          <div className="lp-stats__heading">
            <span className="lp-live-ping" aria-hidden>
              <span className="lp-live-ping__ring" />
              <span className="lp-live-ping__core" />
            </span>
            <h2 id="lp-stats-title" className="lp-label lp-index">
              <span className="lp-index__num">04</span>
              <span>Live network · Public records today</span>
            </h2>
          </div>
          <IntentLink href="/explore" className="lp-pill lp-pill--soft lp-pill--sm">
            Browse directory <LpArrow />
          </IntentLink>
        </header>

        <ul className="lp-stats__row">
          {items.map((item) => {
            const inner = (
              <>
                <span className="lp-stats__value" data-loading={item.value === null || undefined}>
                  {item.value === null
                    ? "-"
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
