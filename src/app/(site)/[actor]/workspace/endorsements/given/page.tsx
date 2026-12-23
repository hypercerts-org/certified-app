// /[actor]/workspace/endorsements/given: endorsements the workspace's account
// gave.

import type { Metadata } from "next";
import { Suspense } from "react";
import { workspaceDid } from "@/components/workspace/workspace-access";
import {
  EndorsementRowsSkeleton,
  GivenEndorsements,
} from "@/components/workspace/workspace-endorsements";
import { listEndorsementListsWithItems, listEndorsements } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "Endorsements given", robots: { index: false } };

async function Given({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [page, lists] = await Promise.all([
    listEndorsements(did, "given"),
    listEndorsementListsWithItems(did),
  ]);
  const listsByAward = new Map<string, Array<{ rkey: string; title: string }>>();
  for (const list of lists) {
    for (const itemUri of list.itemUris) {
      const existing = listsByAward.get(itemUri);
      if (existing) existing.push({ rkey: list.rkey, title: list.title });
      else listsByAward.set(itemUri, [{ rkey: list.rkey, title: list.title }]);
    }
  }
  return <GivenEndorsements repo={did} page={page} listsByAward={listsByAward} />;
}

export default function GivenPage({ params }: PageProps<"/[actor]/workspace/endorsements/given">) {
  return (
    <Suspense fallback={<EndorsementRowsSkeleton />}>
      <Given params={params} />
    </Suspense>
  );
}
