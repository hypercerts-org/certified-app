import { Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BackLink } from "@/components/back-link";
import { AddItemsDialog, DeleteListDialog, EditListDialog } from "@/components/list-dialogs";
import { ListItemsSkeleton } from "@/components/list-items";
import { ManageListItems } from "@/components/manage-list-items";
import { PageTitle } from "@/components/page-title";
import { PendingSync } from "@/components/pending-sync";
import { workspaceDid } from "@/components/workspace-access";
import { findPendingList, mergePendingListDetail } from "@/lib/hypercerts/pending-writes";
import { getList, getListItems } from "@/lib/hypercerts/queries";
import { LIST_KINDS } from "@/lib/lists";
import { workspaceHref } from "@/lib/routes";
import { isRkey } from "@/lib/validate";

export const metadata: Metadata = { title: "List", robots: { index: false } };

/** Short fingerprint of a list's items so paginated pages reset after any add or remove. */
function listRevision(uris: string[]): string {
  let hash = 2166136261;
  for (const uri of uris) {
    for (let i = 0; i < uri.length; i++) {
      hash ^= uri.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    hash ^= 10;
    hash = Math.imul(hash, 16777619);
  }
  return `${uris.length}-${(hash >>> 0).toString(36)}`;
}

async function Content({ params }: { params: Promise<{ actor: string; rkey: string }> }) {
  const { rkey } = await params;
  if (!isRkey(rkey)) notFound();
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const fetched = await getList(did, rkey);
  let baseList = fetched;
  let createdPending = false;
  if (!baseList) {
    const match = await findPendingList(did, rkey);
    if (!match) notFound();
    baseList = { ...match, description: match.summary, itemUris: [] };
    createdPending = true;
  }
  const first = createdPending ? { items: [], cursor: null } : await getListItems(baseList);
  const merged = await mergePendingListDetail(baseList, first.items);
  const list = merged.list;
  const kind = LIST_KINDS.find((k) => k.label === list.kind) ?? LIST_KINDS[0];
  return (
    <div className="manage-list">
      <PendingSync
        active={createdPending || merged.hasPending}
        repo={did}
        bucket="listItems"
        listUri={list.uri}
      />
      <BackLink fallbackHref={`${workspaceHref(did)}/lists`} />
      <div className="work-page-head">
        <div>
          <PageTitle className="workspace-title">
            <span dir="auto">{list.title}</span>
          </PageTitle>
          <Text tone="muted">
            {/* An empty list's "No items yet" below says it; no "0 items" here. */}
            {kind.label} list
            {list.itemCount > 0 &&
              ` · ${list.itemCount === 1 ? "1 item" : `${list.itemCount} items`}`}
          </Text>
        </div>
        <div className="manage-list-actions">
          <AddItemsDialog repo={did} rkey={rkey} noun={kind.noun} />
          <EditListDialog
            repo={did}
            rkey={rkey}
            title={list.title}
            description={list.description ?? list.summary ?? ""}
          />
          <DeleteListDialog repo={did} rkey={rkey} title={list.title} itemCount={list.itemCount} />
        </div>
      </div>
      {(list.description ?? list.summary) && (
        <Text className="prewrap" dir="auto">
          {list.description ?? list.summary}
        </Text>
      )}
      <ManageListItems
        repo={did}
        rkey={rkey}
        list={list.uri}
        kind={list.kind}
        initial={{ items: merged.items, cursor: first.cursor }}
        revision={listRevision(list.itemUris)}
      />
    </div>
  );
}

/** One of the workspace account's lists, to manage: its details and items. */
export default function Page({ params }: PageProps<"/[actor]/workspace/lists/[rkey]">) {
  return (
    <Suspense fallback={<ListItemsSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}
