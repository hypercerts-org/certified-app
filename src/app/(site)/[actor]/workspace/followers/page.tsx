// /[actor]/workspace/followers: who follows the workspace's account.

import type { Metadata } from "next";
import { Suspense } from "react";
import { PeopleListSkeleton } from "@/components/accounts/people-list";
import { FollowAccountsList } from "@/components/social/follow-lists";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { getFollows } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Followers", robots: { index: false } };

async function Followers({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  return (
    <FollowAccountsList
      initial={await getFollows(did, "followers")}
      target={{ kind: "followers", actor: did }}
      empty="No followers yet"
      variant="table"
    />
  );
}

export default function FollowersPage({ params }: PageProps<"/[actor]/workspace/followers">) {
  return (
    <Suspense fallback={<PeopleListSkeleton />}>
      <Followers params={params} />
    </Suspense>
  );
}
