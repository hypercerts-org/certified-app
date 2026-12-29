// The top bar on narrower screens, and who the navigation is for.

import { Skeleton } from "@hypercerts-org/ui-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { cache, type ReactNode, Suspense } from "react";
import { SignInButton } from "@/components/accounts/sign-in-button";
import { DockHelpButton, TabletHelpMenu } from "@/components/layout/help-menu";
import {
  AppsDestination,
  PhoneHeaderBrand,
  SignedInPrimaryDestinations,
  SignedOutPrimaryDestinations,
} from "@/components/layout/site-destinations";
import { type Account, DockAccountButton, TabletAccountMenu } from "@/components/layout/site-nav";
import { MobileSearchButton } from "@/components/layout/site-search";
import { Wordmark } from "@/components/layout/wordmark";
import type { Did } from "@/lib/records/identifiers";
import { getActingAs } from "@/server/auth/acting-as";
import { getUser, SessionUnavailableError } from "@/server/auth/dal";
import { getMemberships } from "@/server/groups/memberships";
import { getActor } from "@/server/hypercerts/queries";
import { logError } from "@/server/telemetry/log";

// Below 64rem, navigation splits into two calm surfaces:
// - Tablet (48rem–63.99rem): sticky frosted top bar with the desktop sidebar's
//   3 groups (Workspace, Network, Apps) plus Search and Account/Help.
// - Phone (< 48rem): sticky frosted top bar (page title + right page action
//   or Sign in) paired with a 5-slot icon-only floating frosted pill dock at
//   the bottom (Workspace, Network, Apps, Search, Account — or Explore, Graph,
//   Apps, Search, Help when signed out).
// Wider (>= 64rem), AppSidebar takes over. Public chrome stays cached; every
// auth read lives inside a Suspense boundary.
export function SiteHeader() {
  return (
    <>
      <header className="site-header">
        <div className="site-header-row">
          <Link href="/" className="brand desktop-only" aria-label="Certified.app home">
            <Wordmark variant="certified-app" faded height={18} decorative />
          </Link>
          <PhoneHeaderBrand />
          <nav aria-label="Main" className="site-nav desktop-only">
            <Suspense fallback={<SignedOutPrimaryDestinations variant="top" />}>
              <PrimaryDestinations variant="top" />
            </Suspense>
            <AppsDestination variant="top" />
          </nav>
          <div className="site-header-actions">
            <div id="phone-header-action" className="phone-header-action phone-only" />
            <div className="site-header-tablet-actions desktop-only">
              <MobileSearchButton variant="icon" />
            </div>
            <Suspense fallback={null}>
              <HeaderAccount />
            </Suspense>
          </div>
        </div>
      </header>
      <div className="bottom-nav-wrap phone-only">
        <nav aria-label="Main" className="bottom-nav">
          <Suspense fallback={<SignedOutPrimaryDestinations variant="bottom" />}>
            <PrimaryDestinations variant="bottom" />
          </Suspense>
          <AppsDestination variant="bottom" />
          <MobileSearchButton variant="dock" />
          <Suspense fallback={<DockHelpButton />}>
            <DockEndSlot />
          </Suspense>
        </nav>
      </div>
    </>
  );
}

async function PrimaryDestinations({ variant }: { variant: "top" | "bottom" }) {
  const identity = await getNavigationIdentity();
  if (!identity) return <SignedOutPrimaryDestinations variant={variant} />;
  return (
    <SignedInPrimaryDestinations
      variant={variant}
      did={identity.actingAs}
      isGroup={identity.isGroup}
    />
  );
}

/** Signed in, tablet account popover; signed out, tablet Help button + Sign in (phone & tablet). */
async function HeaderAccount() {
  if (!(await getNavigationIdentity())) {
    return (
      <>
        <TabletHelpMenu />
        <SignInButton variant="secondary" />
      </>
    );
  }
  return (
    <Suspense
      fallback={<Skeleton variant="box" className="skeleton-account-avatar desktop-only" />}
    >
      <TabletAccountLoaded />
    </Suspense>
  );
}

async function TabletAccountLoaded() {
  const account = await getAccount();
  return account ? <TabletAccountMenu account={account} /> : null;
}

/** Phone floating dock's 5th slot: active avatar + Account sheet when signed in, Help when signed out. */
async function DockEndSlot() {
  if (!(await getNavigationIdentity())) return <DockHelpButton />;
  return (
    <Suspense
      fallback={
        <span className="bottom-nav-item" aria-hidden>
          <Skeleton variant="circle" className="bottom-nav-avatar" />
        </span>
      }
    >
      <DockAccountLoaded />
    </Suspense>
  );
}

async function DockAccountLoaded() {
  const account = await getAccount();
  return account ? <DockAccountButton account={account} /> : <DockHelpButton />;
}

/** Its children, only for someone signed in. */
export async function SignedIn({ children }: { children: ReactNode }) {
  return (await getNavigationIdentity()) ? children : null;
}

/**
 * The signed-in account as the navigation shows it (the top bar and the
 * sidebar), or null when signed out. Once per request.
 */
export const getAccount = cache(async (): Promise<Account | null> => {
  try {
    return await readAccount();
  } catch (err) {
    unstable_rethrow(err); // Next's own signals (prerendering, redirects) pass through
    // The chrome of every page, public ones included, renders this: a Valkey
    // or API outage shows the signed-out navigation (and is logged) rather
    // than failing the page. It changes no session.
    logError("[account] navigation account failed", err);
    return null;
  }
});

/**
 * Who the navigation is for, without the profile: the signed-in account and
 * whom it acts as, or null when signed out. Fast (the session and the
 * memberships are cached), so the sidebar's signed-in pieces don't wait for
 * the account's name and picture. Like getAccount, an outage shows the
 * signed-out navigation rather than failing the page.
 */
export const getNavigationIdentity = cache(
  async (): Promise<{ did: Did; actingAs: Did; isGroup: boolean } | null> => {
    try {
      const user = await getUser();
      if (!user) return null;
      const actingAs = (await getActingAs()) ?? user.did;
      let isGroup = actingAs !== user.did;
      if (!isGroup) {
        try {
          const memberships = await getMemberships();
          isGroup = Array.isArray(memberships) && memberships.some((m) => m.groupDid === actingAs);
        } catch (err) {
          unstable_rethrow(err);
          if (!(err instanceof SessionUnavailableError)) {
            logError("[account] navigation membership check failed", err);
          }
        }
      }
      return { did: user.did, actingAs, isGroup };
    } catch (err) {
      unstable_rethrow(err); // Next's own signals (prerendering, redirects) pass through
      logError("[account] navigation identity failed", err);
      return null;
    }
  },
);

async function readAccount(): Promise<Account | null> {
  const identity = await getNavigationIdentity();
  if (!identity) return null;

  // An account that has never written a Certified profile has no API view.
  const actingAs = identity.actingAs !== identity.did ? identity.actingAs : null;
  const [actor, organization] = await Promise.all([
    getActor(identity.did),
    actingAs ? getActor(actingAs) : undefined,
  ]);
  return {
    did: identity.did,
    displayName: actor?.displayName ?? identity.did,
    handle: actor?.handle ?? null,
    avatarUrl: actor?.avatarUrl ?? null,
    isOrganization: actor?.isOrganization,
    isGroup: identity.isGroup,
    actingAs: actingAs
      ? {
          did: actingAs,
          handle: organization?.handle ?? null,
          displayName: organization?.displayName ?? actingAs,
          avatarUrl: organization?.avatarUrl ?? null,
          isOrganization: true,
        }
      : null,
  };
}
