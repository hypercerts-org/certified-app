import { Avatar } from "@hypercerts-org/ui-react";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { avatarOf } from "@/components/actor";
import { IntentLink } from "@/components/intent-link";
import LandingTopBarShell from "@/components/landing/landing-topbar-shell";
import { LinkPending } from "@/components/link-pending";
import { getAccount } from "@/components/site-header";
import { Wordmark } from "@/components/wordmark";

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
          <LinkPending />
        </IntentLink>
        <IntentLink href="/apps" className="lp-topbar__link lp-topbar__link--desktop">
          Apps
          <LinkPending />
        </IntentLink>
        <IntentLink href="/help" className="lp-topbar__link lp-topbar__link--desktop">
          Help
          <LinkPending />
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
        <Avatar {...avatarOf(account)} size="sm" />
        Open app
        <LinkPending />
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
