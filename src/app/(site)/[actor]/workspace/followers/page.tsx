import type { Metadata } from "next";
import { Suspense } from "react";
import { FollowAccountsList } from "@/components/follow-lists";
import { PeopleListSkeleton } from "@/components/people-list";
import { workspaceDid } from "@/components/workspace-access";
import { listFollows } from "@/lib/hypercerts/queries";

export const metadata: Metadata = { title: "Followers", robots: { index: false } };

async function Followers({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  return (
    <FollowAccountsList
      initial={await listFollows(did, "followers")}
      target={{ kind: "followers", actor: did }}
      empty="No followers yet"
      variant="table"
    />
  );
}

/** Who follows the workspace's account. */
export default function FollowersPage({ params }: PageProps<"/[actor]/workspace/followers">) {
  return (
    <Suspense fallback={<PeopleListSkeleton />}>
      <Followers params={params} />
    </Suspense>
  );
}
