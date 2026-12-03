import { Skeleton } from "@hypercerts-org/ui-react";
import Link from "next/link";
import { Suspense } from "react";
import { FeedbackButton } from "@/components/feedback-dialog";
import { HelpMenu } from "@/components/help-menu";
import { SidebarGroup, SidebarRows } from "@/components/sidebar-nav";
import { getAccount, getNavigationIdentity, SignedIn } from "@/components/site-header";
import { SidebarAccountMenu } from "@/components/site-nav";
import { SidebarSearch } from "@/components/site-search";
import { Wordmark } from "@/components/wordmark";

// The app's navigation from 64rem: a sidebar on the left, full height, in
// place of the top bar (site-header.tsx), which takes over below 64rem.
//
// Everything that is the same for everyone (the search, Network, Ecosystem,
// Help) renders at once, in the cached shell. Only what depends on who is
// signed in streams in, each piece on its own: the account control, the
// Workspace group (Overview, Projects, [Members for groups], Profile, Settings), and
// Feed. Signed out, they render nothing; signed in, they take their place.
export function AppSidebar() {
  return (
    <header className="app-sidebar">
      <Link href="/" className="sidebar-brand" aria-label="Certified.app home">
        <Wordmark variant="certified-app" faded height={18} decorative />
      </Link>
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
        <SidebarGroup label="Ecosystem">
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

/** Signed in, the account control (signed out, Sign in is at the page's top right). */
async function AccountSlot() {
  if (!(await getNavigationIdentity())) return null;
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
  const isGroup = identity.actingAs !== identity.did;
  return <SidebarRows group="settings" did={identity.actingAs} isGroup={isGroup} />;
}

/** Signed in, the workspace of whomever you act as. */
async function WorkspaceGroup() {
  const identity = await getNavigationIdentity();
  if (!identity) return null;
  const isGroup = identity.actingAs !== identity.did;
  return (
    <SidebarGroup label="Workspace">
      <SidebarRows group="workspace" did={identity.actingAs} isGroup={isGroup} />
    </SidebarGroup>
  );
}
