// The landing page's top bar: wordmark, links and the account button.

import { Avatar } from "@hypercerts-org/ui-react";
import { ArrowUpRight } from "@hypercerts-org/ui-react/icons";
import Link from "next/link";
import { Suspense } from "react";
import { toAvatarProps } from "@/components/accounts/actor";
import LandingTopBarShell from "@/components/landing/landing-topbar-shell";
import { getAccount } from "@/components/layout/site-header";
import { Wordmark } from "@/components/layout/wordmark";
import { IntentLink } from "@/components/ui/intent-link";

/**
 * Floating sticky topbar matching hypercerts.org v2: Certified.app wordmark
 * left, centered primary navigation on desktop, Docs + pill Sign in (or Open
 * app with avatar when signed in) right. Only AccountButton reads the session,
 * behind its own Suspense boundary so /welcome stays cached.
 */
export default function LandingTopBar() {
  return (
    <LandingTopBarShell>
      <Link href="/welcome" className="lp-topbar__home" aria-label="Certified.app home">
        <Wordmark variant="certified-app" faded height={20} decorative />
      </Link>

      <nav className="lp-topbar__nav" aria-label="Primary">
        <IntentLink href="/explore" className="lp-topbar__link">
          Explore
        </IntentLink>
        <IntentLink href="/apps" className="lp-topbar__link lp-topbar__link--desktop">
          Apps
        </IntentLink>
        <IntentLink href="/help" className="lp-topbar__link lp-topbar__link--desktop">
          Help
        </IntentLink>
      </nav>

      <div className="lp-topbar__actions">
        <a
          href="https://docs.hypercerts.org/"
          target="_blank"
          rel="noopener noreferrer"
          className="lp-topbar__link lp-topbar__link--desktop"
        >
          Docs
          <ArrowUpRight size={13} strokeWidth={1.65} aria-hidden />
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
        <Suspense fallback={null}>
          <AccountButton />
        </Suspense>
      </div>
    </LandingTopBarShell>
  );
}

async function AccountButton() {
  const account = await getAccount();
  if (account) {
    return (
      <Link href="/workspace" className="lp-pill lp-pill--soft lp-pill--account">
        <Avatar {...toAvatarProps(account)} size="sm" />
        Open app
      </Link>
    );
  }
  return (
    <form method="post" action="/oauth/sign-in">
      <input type="hidden" name="returnTo" value="/workspace" />
      <button type="submit" className="lp-pill lp-pill--solid lp-pill--sm">
        Sign in
      </button>
    </form>
  );
}
