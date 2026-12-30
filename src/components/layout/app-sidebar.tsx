// The sidebar: the app's navigation on wide screens (from 64rem).

import { Skeleton } from "@hypercerts-org/ui-react";
import { User } from "@hypercerts-org/ui-react/icons";
import Link from "next/link";
import { Suspense } from "react";
import { SignInButton } from "@/components/accounts/sign-in-button";
import { FeedbackButton } from "@/components/layout/feedback-dialog";
import { HelpMenu } from "@/components/layout/help-menu";
import { SidebarGroup, SidebarRows } from "@/components/layout/sidebar-nav";
import { getAccount, getNavigationIdentity, SignedIn } from "@/components/layout/site-header";
import { SidebarAccountMenu } from "@/components/layout/site-nav";
import { SidebarSearch } from "@/components/layout/site-search";
import { Wordmark } from "@/components/layout/wordmark";

// The app's navigation from 64rem: a sidebar on the left, full height, in
// place of the top bar (site-header.tsx), which takes over below 64rem.
//
// Everything that is the same for everyone (the search, Network, Ecosystem,
// Help) renders at once, in the cached shell. Only what depends on who is
// signed in streams in, each piece on its own: the account control, the
// Workspace group (Overview, Projects, [Members/Groups], Recognition, Profile),
// Settings in the footer, and Feed. Signed out, they render nothing; signed in, they take their place.
export function AppSidebar() {
  return (
    <header id="app-sidebar" className="app-sidebar">
      <div className="sidebar-top">
        <Link
          href="/"
          className="sidebar-brand"
          aria-label="Certified.app home"
          data-tooltip="Certified.app"
        >
          <Wordmark
            variant="certified-app"
            faded
            height={18}
            decorative
            className="sidebar-wordmark-full"
          />
          <Wordmark variant="mark" height={22} decorative className="sidebar-wordmark-mark" />
        </Link>
      </div>
      <Suspense fallback={null}>
        <AccountSlot />
      </Suspense>
      <SidebarSearch />
      <nav aria-label="Main" className="sidebar-nav">
        <Suspense fallback={null}>
          <WorkspaceGroup />
        </Suspense>
        <SidebarGroup label="Network">
          <Suspense fallback={null}>
            <SignedIn>
              <SidebarRows group="feed" />
            </SignedIn>
          </Suspense>
          <SidebarRows group="network" />
        </SidebarGroup>
        <SidebarGroup label="Connected">
          <SidebarRows group="ecosystem" />
        </SidebarGroup>
      </nav>
      <ul className="sidebar-list sidebar-foot">
        <Suspense fallback={null}>
          <SettingsRow />
        </Suspense>
        <li>
          <FeedbackButton className="sidebar-item" />
        </li>
        <li>
          <HelpMenu className="sidebar-item" />
        </li>
      </ul>
    </header>
  );
}

/** Signed in, the account control; signed out, Sign in in the same slot. */
async function AccountSlot() {
  if (!(await getNavigationIdentity())) {
    return (
      <div className="sidebar-account-slot">
        <SignInButton
          buttonClassName="sidebar-account sidebar-sign-in"
          ariaLabel="Sign in"
          tooltip="Sign in"
        >
          <span className="sidebar-account-avatar sidebar-sign-in-avatar" aria-hidden>
            <User size={16} strokeWidth={1.75} />
          </span>
          <span className="sidebar-account-text">
            <span className="sidebar-account-name">Sign in</span>
            <span className="sidebar-account-handle">Access your workspace</span>
          </span>
        </SignInButton>
      </div>
    );
  }
  return (
    <div className="sidebar-account-slot">
      <Suspense fallback={<AccountControlSkeleton />}>
        <AccountControl />
      </Suspense>
    </div>
  );
}

async function AccountControl() {
  const account = await getAccount();
  return account ? <SidebarAccountMenu account={account} /> : null;
}

/** Shaped like the account control: the picture, the name and the line under it. */
function AccountControlSkeleton() {
  return (
    <div className="sidebar-account" aria-hidden>
      <Skeleton variant="box" className="skeleton-person-avatar" />
      <Skeleton variant="text" lines={2} className="sidebar-account-text" />
    </div>
  );
}

/** Signed in, Settings for whomever you act as, pinned above Send feedback. */
async function SettingsRow() {
  const identity = await getNavigationIdentity();
  if (!identity) return null;
  return <SidebarRows group="settings" did={identity.actingAs} isGroup={identity.isGroup} />;
}

/** Signed in, the workspace of whomever you act as. */
async function WorkspaceGroup() {
  const identity = await getNavigationIdentity();
  if (!identity) return null;
  return (
    <SidebarGroup label="Workspace">
      <SidebarRows group="workspace" did={identity.actingAs} isGroup={identity.isGroup} />
    </SidebarGroup>
  );
}
