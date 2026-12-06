import { NewBadge } from "@/components/workspace-badges";
import { WorkspaceTabbedLayout, type WorkspaceTabSpec } from "@/components/workspace-section-head";
import { hasPendingEntries, mergePendingBadgeAwards } from "@/lib/hypercerts/pending-writes";
import {
  getAcceptedBadgeCount,
  getAwardedBadges,
  getRejectedBadgeCount,
  getUnclaimedBadgeCount,
  getWorkspaceAwardedBadgeCount,
} from "@/lib/hypercerts/queries";

// Workspace → Badges: those others awarded the account (Received), and the
// badges it created or awarded to others (Awarded). Each tab is its own page
// under the tab bar; counts and rows are cached public data.

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Received", path: "" },
  { label: "Awarded", path: "/awarded" },
];

async function loadCounts(did: string) {
  const [accepted, unclaimed, rejected, hasPendingAwards] = await Promise.all([
    getAcceptedBadgeCount(did),
    getUnclaimedBadgeCount(did),
    getRejectedBadgeCount(did),
    hasPendingEntries("badgeAwards", did),
  ]);
  const awardedCount = hasPendingAwards
    ? (await mergePendingBadgeAwards(did, (await getAwardedBadges(did)).badges)).items.length
    : await getWorkspaceAwardedBadgeCount(did);
  return [accepted + unclaimed + rejected, awardedCount].map((n) =>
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
