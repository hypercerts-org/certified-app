import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { HypercertsMark, Wordmark } from "@/components/wordmark";

const COPYRIGHT_YEAR = 2026;

/**
 * Minimal site footer shared by the app shell and the landing page: wordmark +
 * Hypercerts Foundation stewardship on the left, product and legal links on the
 * right. Static Server Component so cached pages stay cached.
 */
export function SiteFooter({ variant = "app" }: { variant?: "app" | "landing" }) {
  return (
    <footer className={variant === "landing" ? "site-footer site-footer--landing" : "site-footer"}>
      <div className="site-footer-row">
        <div className="site-footer-left">
          <Wordmark variant="certified-app" faded height={14} className="site-footer-wordmark" />
          <span className="site-footer-copy">
            <HypercertsMark size={12} className="site-footer-mark" />
            <span>
              Operated by{" "}
              <a
                href="https://hypercerts.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="site-footer-foundation"
              >
                Hypercerts Foundation
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>{" "}
              · © {COPYRIGHT_YEAR}
            </span>
          </span>
        </div>
        <nav className="site-footer-nav" aria-label="Footer links">
          <span className="site-footer-group">
            <Link href="/welcome" className="site-footer-link">
              Welcome
            </Link>
            <Link href="/explore" className="site-footer-link">
              Explore
            </Link>
            <Link href="/apps" className="site-footer-link">
              Apps
            </Link>
            <Link href="/help" className="site-footer-link">
              Help
            </Link>
            <a
              href="https://hypercerts.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="site-footer-link"
            >
              Hypercerts.org
              <ArrowUpRight size={12} strokeWidth={1.75} aria-hidden />
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
            <a
              href="https://docs.hypercerts.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="site-footer-link"
            >
              Docs
              <ArrowUpRight size={12} strokeWidth={1.75} aria-hidden />
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
            <a
              href="https://github.com/hypercerts-org"
              target="_blank"
              rel="noopener noreferrer"
              className="site-footer-link"
            >
              GitHub
              <ArrowUpRight size={12} strokeWidth={1.75} aria-hidden />
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </span>
          <span className="site-footer-group">
            <Link href="/terms" className="site-footer-link">
              Terms
            </Link>
            <Link href="/privacy" className="site-footer-link">
              Privacy
            </Link>
            <Link href="/imprint" className="site-footer-link">
              Imprint
            </Link>
          </span>
        </nav>
      </div>
    </footer>
  );
}
