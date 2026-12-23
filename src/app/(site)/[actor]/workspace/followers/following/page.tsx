// /[actor]/workspace/followers/following: whom the workspace's account follows:
// accounts, then projects, each with Following to unfollow.

import { Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PeopleListSkeleton } from "@/components/accounts/people-list";
import { FollowingLists } from "@/components/social/follow-lists";
import { workspaceDid } from "@/components/workspace/workspace-access";
import { workspaceHref } from "@/lib/navigation/routes";
import { getActingAs } from "@/server/auth/acting-as";
import { listFollows, listProjectsFollowed } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Following", robots: { index: false } };

async function Following({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [accounts, projects, actingAs] = await Promise.all([
    listFollows(did, "following"),
    listProjectsFollowed(did),
    getActingAs(),
  ]);
  // Unfollowing acts as the account you act as: only in its own workspace.
  const asThis = actingAs === did;
  return (
    <>
      {!asThis && (accounts.items.length > 0 || projects.items.length > 0) && (
        <Text size="body-sm" tone="muted">
          To unfollow, act as this account (in the account menu).
        </Text>
      )}
      <FollowingLists
        did={did}
        accounts={accounts}
        projects={projects}
        actingAs={asThis ? did : null}
        path={`${workspaceHref(did)}/followers/following`}
        variant="table"
      />
    </>
  );
}

export default function FollowingPage({
  params,
}: PageProps<"/[actor]/workspace/followers/following">) {
  return (
    <Suspense fallback={<PeopleListSkeleton />}>
      <Following params={params} />
    </Suspense>
  );
}
