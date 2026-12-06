import { WorkspaceTabbedLayout, type WorkspaceTabSpec } from "@/components/workspace-section-head";
import { formatCount } from "@/lib/format";
import { hasPendingEntries, mergePendingFollowCounts } from "@/lib/hypercerts/pending-writes";
import { getFollowCounts, listFollows, listProjectsFollowed } from "@/lib/hypercerts/queries";

// Workspace → Followers: who follows the account, and whom it follows
// (accounts and projects), each its own page under the tab bar. Following
// counts both kinds, as the profile does.

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Followers", path: "" },
  { label: "Following", path: "/following" },
];

async function loadCounts(did: string) {
  const [indexed, hasPending] = await Promise.all([
    getFollowCounts(did),
    hasPendingEntries("follows", did),
  ]);
  const { counts } = hasPending
    ? await Promise.all([listFollows(did, "following"), listProjectsFollowed(did)]).then(
        ([followingAccounts, followingProjects]) =>
          mergePendingFollowCounts(
            did,
            indexed,
            new Set(followingAccounts.items.map((row) => row.actor.did)),
            new Set(followingProjects.items.map((row) => row.project.uri)),
          ),
      )
    : { counts: indexed };
  return [
    counts.followers > 0 ? formatCount(counts.followers) : undefined,
    counts.following > 0
      ? `${formatCount(counts.following)}${counts.followingMore ? "+" : ""}`
      : undefined,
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
