import { NewBadge } from "@/components/workspace-badges";
import { WorkspaceTabbedLayout, type WorkspaceTabSpec } from "@/components/workspace-section-head";
import {
  getAcceptedBadgeCount,
  getAwardedBadgeCount,
  getRejectedBadgeCount,
  getUnclaimedBadgeCount,
  getYourBadgeCount,
} from "@/lib/hypercerts/queries";

// Workspace → Badges: those others awarded the account (Received), those it
// awarded others (Awarded), and the badges it created to award (Your
// badges). Each tab is its own page under the tab bar; counts and rows are
// cached public data.

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Received", path: "" },
  { label: "Awarded", path: "/awarded" },
  { label: "Your badges", path: "/yours" },
];

async function loadCounts(did: string) {
  const [accepted, unclaimed, rejected, awarded, yours] = await Promise.all([
    getAcceptedBadgeCount(did),
    getUnclaimedBadgeCount(did),
    getRejectedBadgeCount(did),
    getAwardedBadgeCount(did),
    getYourBadgeCount(did),
  ]);
  return [accepted + unclaimed + rejected, awarded, yours].map((n) =>
    n > 0 ? String(n) : undefined,
  );
}

export default function BadgesLayout({
  children,
  params,
}: LayoutProps<"/[actor]/workspace/badges">) {
  return (
    <WorkspaceTabbedLayout
      title="Badges"
      section="/badges"
      tabs={TABS}
      params={params}
      loadCounts={loadCounts}
      renderAction={(did) => <NewBadge repo={did} />}
    >
      {children}
    </WorkspaceTabbedLayout>
  );
}
