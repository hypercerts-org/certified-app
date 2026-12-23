// /[actor]/workspace/endorsements/lists: the endorsement lists the workspace's
// account keeps.

import type { Metadata } from "next";
import { Suspense } from "react";
import { ListGroupsSkeleton } from "@/components/profile/profile-lists";
import { workspaceDid } from "@/components/workspace/workspace-access";
import { EndorsementLists } from "@/components/workspace/workspace-endorsements";
import { workspaceHref } from "@/lib/navigation/routes";
import { listLists } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Endorsement lists", robots: { index: false } };

async function Lists({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const { lists } = await listLists(did);
  return (
    <EndorsementLists
      lists={lists.filter((list) => list.kind === "Endorsements")}
      base={`${workspaceHref(did)}/lists`}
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
