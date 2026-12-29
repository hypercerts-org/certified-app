// /[actor]/workspace/endorsements/lists: the endorsement lists the workspace's
// account keeps.

import type { Metadata } from "next";
import { Suspense } from "react";
import { ListGroupsSkeleton } from "@/components/profile/profile-lists";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { EndorsementLists } from "@/components/workspace/workspace-endorsements";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { getLists } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Endorsement lists", robots: { index: false } };

async function Lists({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const { lists } = await getLists(did);
  return (
    <EndorsementLists
      lists={lists.filter((list) => list.kind === "Endorsements")}
      base={`${getWorkspaceHref(did)}/lists`}
    />
  );
}

export default function ListsPage({ params }: PageProps<"/[actor]/workspace/endorsements/lists">) {
  return (
    <Suspense fallback={<ListGroupsSkeleton />}>
      <Lists params={params} />
    </Suspense>
  );
}
