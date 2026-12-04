import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { HypercertsMark, Wordmark } from "@/components/wordmark";

const COPYRIGHT_YEAR = 2026;

const COLUMNS = [
  {
    header: "Product",
    links: [
      { label: "Explore", href: "/explore", external: false },
      { label: "Connected apps", href: "/apps", external: false },
      { label: "Help & FAQ", href: "/help", external: false },
      { label: "Sign in", href: "/sign-in", external: false },
    ],
  },
  {
    header: "Protocol",
    links: [
      { label: "hypercerts.org", href: "https://hypercerts.org/", external: true },
      { label: "Developer docs", href: "https://docs.hypercerts.org/", external: true },
      { label: "GitHub", href: "https://github.com/hypercerts-org", external: true },
      { label: "AT Protocol", href: "https://atproto.com/", external: true },
    ],
  },
  {
    header: "Legal",
    links: [
      { label: "Terms", href: "/terms", external: false },
      { label: "Privacy", href: "/privacy", external: false },
      { label: "Imprint", href: "/imprint", external: false },
      { label: "DSA", href: "/dsa", external: false },
    ],
  },
] as const;

/**
 * Landing-only footer matching hypercerts.org v2: a rounded night plate above
 * a thin mono colophon bar laid directly on the warm stone canvas.
 */
export default function LandingFooter() {
  return (
    <footer className="lp-frame lp-footer">
      <div className="lp-panel lp-panel--night">
        <div className="lp-panel-pad lp-footer__grid">
          <div className="lp-footer__brand">
            <Wordmark variant="certified-app" height={20} decorative className="lp-footer__logo" />
            <p className="lp-statement lp-footer__statement">
              One account. Your work.{" "}
              <span className="lp-tone-2--dark">
                Open impact accounts operated by Hypercerts Foundation.
              </span>
            </p>
            <a href="mailto:team@hypercerts.org" className="lp-footer__email">
              team@hypercerts.org
            </a>
          </div>
          <nav aria-label="Footer" className="lp-footer__nav">
            {COLUMNS.map((col) => (
              <div key={col.header}>
                <h2 className="lp-label lp-footer__col-head">{col.header}</h2>
                <ul className="lp-footer__list">
                  {col.links.map((item) => (
                    <li key={item.label}>
                      {item.external ? (
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="lp-footer__link"
                        >
                          {item.label}
                          <ArrowUpRight size={13} strokeWidth={1.6} aria-hidden />
                          <span className="visually-hidden"> (opens in a new tab)</span>
                        </a>
                      ) : (
                        <IntentLink href={item.href} className="lp-footer__link">
                          {item.label}
                        </IntentLink>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
      </div>

      <div className="lp-footer__colophon">
        <span className="lp-footer__steward">
          <HypercertsMark size={13} className="lp-footer__mark" />
          Operated by Hypercerts Foundation
        </span>
        <span className="lp-footer__rule" aria-hidden />
        <ul className="lp-footer__legal">
          <li>
            <Link href="/privacy">Privacy</Link>
          </li>
          <li>
            <Link href="/terms">Terms</Link>
          </li>
          <li>
            <Link href="/imprint">Imprint</Link>
          </li>
          <li>© {COPYRIGHT_YEAR}</li>
        </ul>
      </div>
    </footer>
  );
}
