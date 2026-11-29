import { WorkspaceTabbedLayout, type WorkspaceTabSpec } from "@/components/workspace-section-head";
import { getFollowCounts } from "@/lib/hypercerts/queries";

// Workspace → Followers: who follows the account, and whom it follows
// (accounts and projects), each its own page under the tab bar. Following
// counts both kinds, as the profile does.

const numberFormat = new Intl.NumberFormat("en");

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Followers", path: "" },
  { label: "Following", path: "/following" },
];

async function loadCounts(did: string) {
  const counts = await getFollowCounts(did);
  return [
    numberFormat.format(counts.followers),
    `${numberFormat.format(counts.following)}${counts.followingMore ? "+" : ""}`,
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
