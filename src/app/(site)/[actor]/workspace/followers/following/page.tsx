import { Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { FollowingLists } from "@/components/follow-lists";
import { PendingSync } from "@/components/pending-sync";
import { PeopleListSkeleton } from "@/components/people-list";
import { workspaceDid } from "@/components/workspace-access";
import { getActingAs } from "@/lib/acting-as";
import {
  mergePendingFollowingAccounts,
  mergePendingFollowingProjects,
} from "@/lib/hypercerts/pending-writes";
import { listFollows, listProjectsFollowed } from "@/lib/hypercerts/queries";
import { workspaceHref } from "@/lib/routes";

export const metadata: Metadata = { title: "Following", robots: { index: false } };

async function Following({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [accounts, projects, actingAs] = await Promise.all([
    listFollows(did, "following"),
    listProjectsFollowed(did),
    getActingAs(),
  ]);
  const [mergedAccounts, mergedProjects] = await Promise.all([
    mergePendingFollowingAccounts(did, accounts.items),
    mergePendingFollowingProjects(did, projects.items),
  ]);
  // Unfollowing acts as the account you act as: only in its own workspace.
  const asThis = actingAs === did;
  return (
    <>
      <PendingSync
        active={mergedAccounts.hasPending || mergedProjects.hasPending}
        repo={did}
        bucket="follows"
      />
      {!asThis && (mergedAccounts.items.length > 0 || mergedProjects.items.length > 0) && (
        <Text size="body-sm" tone="muted">
          To unfollow, act as this account (in the account menu).
        </Text>
      )}
      <FollowingLists
        did={did}
        accounts={{ ...accounts, items: mergedAccounts.items }}
        projects={{ ...projects, items: mergedProjects.items }}
        actingAs={asThis ? did : null}
        path={`${workspaceHref(did)}/followers/following`}
        variant="table"
      />
    </>
  );
}

/** Whom the workspace's account follows: accounts, then projects, each with Following to unfollow. */
export default function FollowingPage({
  params,
}: PageProps<"/[actor]/workspace/followers/following">) {
  return (
    <Suspense fallback={<PeopleListSkeleton />}>
      <Following params={params} />
    </Suspense>
  );
}
