import type { Metadata } from "next";
import { Suspense } from "react";
import { PendingSync } from "@/components/pending-sync";
import { workspaceDid } from "@/components/workspace-access";
import { EndorsementRowsSkeleton, GivenEndorsements } from "@/components/workspace-endorsements";
import {
  mergePendingEndorsementListMemberships,
  mergePendingEndorsementsGiven,
} from "@/lib/hypercerts/pending-writes";
import { listEndorsementListsWithItems, listEndorsements } from "@/lib/hypercerts/queries";

export const metadata: Metadata = { title: "Endorsements given", robots: { index: false } };

async function Given({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const [page, indexedLists] = await Promise.all([
    listEndorsements(did, "given"),
    listEndorsementListsWithItems(did),
  ]);
  const [{ rows, hasPending }, { lists, hasPending: hasPendingLists }] = await Promise.all([
    mergePendingEndorsementsGiven(did, page.rows),
    mergePendingEndorsementListMemberships(did, indexedLists),
  ]);
  const listsByAward = new Map<string, Array<{ rkey: string; title: string }>>();
  for (const list of lists) {
    for (const itemUri of list.itemUris) {
      const existing = listsByAward.get(itemUri);
      if (existing) existing.push({ rkey: list.rkey, title: list.title });
      else listsByAward.set(itemUri, [{ rkey: list.rkey, title: list.title }]);
    }
  }
  return (
    <>
      <PendingSync active={hasPending} repo={did} bucket="endorsementsGiven" />
      <PendingSync active={hasPendingLists} repo={did} bucket="lists" />
      <GivenEndorsements repo={did} page={{ ...page, rows }} listsByAward={listsByAward} />
    </>
  );
}

/** Endorsements the workspace's account gave. */
export default function GivenPage({ params }: PageProps<"/[actor]/workspace/endorsements/given">) {
  return (
    <Suspense fallback={<EndorsementRowsSkeleton />}>
      <Given params={params} />
    </Suspense>
  );
}
