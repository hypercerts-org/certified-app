// /[actor]/workspace/lists/[rkey]: one of the account's lists, to edit its
// details and items.

import { Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AddItemsDialog, DeleteListDialog, EditListDialog } from "@/components/lists/list-dialogs";
import { ListItemsSkeleton } from "@/components/lists/list-items";
import { ManageListItems } from "@/components/lists/manage-list-items";
import { BackLink } from "@/components/ui/back-link";
import { PageTitle } from "@/components/ui/page-title";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { getPluralForm } from "@/lib/format";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import type { AtUri } from "@/lib/records/identifiers";
import { LIST_KINDS } from "@/lib/records/lists";
import { isRkey } from "@/lib/records/validate";
import { getList, getListItems } from "@/server/hypercerts/queries";

export const metadata: Metadata = { title: "List", robots: { index: false } };

/** Short fingerprint of a list's items so paginated pages reset after any add or remove. */
function getListRevision(uris: AtUri[]): string {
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
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const list = await getList(did, rkey);
  if (!list) notFound();
  const first = await getListItems(list);
  const kind = LIST_KINDS.find((k) => k.label === list.kind) ?? LIST_KINDS[0];
  return (
    <div className="manage-list">
      <BackLink fallbackHref={`${getWorkspaceHref(did)}/lists`} />
      <div className="work-page-head">
        <div>
          <PageTitle className="workspace-title">
            <span dir="auto">{list.title}</span>
          </PageTitle>
          <Text tone="muted">
            {/* An empty list's "No items yet" below says it; no "0 items" here. */}
            {kind.label} list
            {list.itemCount > 0 &&
              ` · ${list.itemCount} ${getPluralForm(list.itemCount, "item", "items")}`}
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
        initial={first}
        revision={getListRevision(list.itemUris)}
      />
    </div>
  );
}

export default function Page({ params }: PageProps<"/[actor]/workspace/lists/[rkey]">) {
  return (
    <Suspense fallback={<ListItemsSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}
