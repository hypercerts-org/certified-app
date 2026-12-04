import { Avatar } from "@hypercerts-org/ui-react";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { avatarOf } from "@/components/actor";
import { IntentLink } from "@/components/intent-link";
import { LinkPending } from "@/components/link-pending";
import { getAccount } from "@/components/site-header";
import { Wordmark } from "@/components/wordmark";

/**
 * The landing page's top bar inside the editorial sheet: Certified.app
 * wordmark on the left, Explore/Apps/Docs navigation plus Sign in (or Open
 * app with avatar when signed in) on the right. Only the account button reads
 * the session, behind its own Suspense boundary.
 */
export default function LandingTopBar() {
  return (
    <header className="lp-topbar">
      <div className="lp-topbar__inner">
        <Link href="/welcome" className="lp-topbar__home" aria-label="Certified.app home">
          <Wordmark variant="certified-app" faded height={18} decorative />
        </Link>
        <div className="lp-topbar__right">
          <nav className="lp-topbar__nav" aria-label="Primary">
            <IntentLink href="/explore" className="lp-topbar__link">
              Explore
              <LinkPending />
            </IntentLink>
            <IntentLink href="/apps" className="lp-topbar__link lp-topbar__link--desktop">
              Apps
              <LinkPending />
            </IntentLink>
            <a
              href="https://docs.hypercerts.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="lp-topbar__link lp-topbar__link--desktop"
            >
              Docs
              <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden />
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </nav>
          <div className="lp-topbar__actions">
            <Suspense fallback={null}>
              <AccountButton />
            </Suspense>
          </div>
        </div>
      </div>
    </header>
  );
}

async function AccountButton() {
  const account = await getAccount();
  if (account) {
    return (
      <Link href="/workspace" className="lp-topbar__btn lp-topbar__btn--account">
        <Avatar {...avatarOf(account)} size="sm" />
        Open app
        <LinkPending />
      </Link>
    );
  }
  return (
    <form method="post" action="/oauth/sign-in">
      <input type="hidden" name="returnTo" value="/workspace" />
      <button type="submit" className="lp-topbar__btn lp-topbar__btn--primary">
        Sign in
      </button>
    </form>
  );
}
