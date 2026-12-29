// The frame of Workspace → Followers: the Followers and Following tabs.

import {
  WorkspaceTabbedLayout,
  type WorkspaceTabSpec,
} from "@/components/workspace/workspace-section-head";
import { formatCount } from "@/lib/format";
import type { Did } from "@/lib/records/identifiers";
import { getAccountStats } from "@/server/hypercerts/queries";

// Workspace → Followers: who follows the account, and whom it follows
// (accounts and projects), each its own page under the tab bar. Following
// counts both kinds, as the profile does.

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Followers", path: "" },
  { label: "Following", path: "/following" },
];

async function loadCounts(did: Did) {
  const [counts] = await getAccountStats(did);
  return [
    counts.followers > 0 ? formatCount(counts.followers) : undefined,
    counts.following > 0 ? formatCount(counts.following) : undefined,
  ];
}

export default function FollowersLayout({
  children,
  params,
}: LayoutProps<"/[actor]/workspace/followers">) {
  return (
    <WorkspaceTabbedLayout
      title="Followers"
      section="/followers"
      tabs={TABS}
      params={params}
      loadCounts={loadCounts}
    >
      {children}
    </WorkspaceTabbedLayout>
  );
}
