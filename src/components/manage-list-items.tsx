"use client";

// A list's items in the workspace, to pick some and remove them: a checkbox
// per item, Select all, Remove from list (and, on endorsement lists, Remove
// and delete). More items load a page at a time, as on the profile.

import { Button, Card, Checkbox, ResponsiveDialog } from "@hypercerts-org/ui-react";
import { ListChecks } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";
import { Empty } from "@/components/empty";
import { ListItemRows } from "@/components/list-items";
import { LoadMoreFooter } from "@/components/load-more-footer";
import { nameOf } from "@/lib/format";
import * as listActions from "@/lib/hypercerts/list-actions";
import type { ListItem, Page } from "@/lib/hypercerts/views";
import { useCursorPages } from "@/lib/use-cursor-pages";
import { didOfUri } from "@/lib/validate";

const itemKey = (item: ListItem) => item.uri;

/** What a checkbox calls an item, for screen readers. */
function itemName(item: ListItem): string {
  switch (item.kind) {
    case "account":
      return nameOf(item.actor);
    case "project":
      return item.project.title;
    case "activity":
      return item.activity.title;
    case "endorsement":
      return `${nameOf(item.issuer)}'s endorsement`;
    case "badge":
      return item.badge.title;
    case "missing":
      return "an unavailable record";
  }
}

export function ManageListItems({
  repo,
  rkey,
  list,
  kind,
  initial,
  revision,
}: {
  repo: string;
  rkey: string;
  list: string;
  kind: string;
  initial: Page<ListItem>;
  revision?: string;
}) {
  const router = useRouter();
  const pageUrl = useCallback(
    (cursor: string) => {
      const params = new URLSearchParams({ list, cursor });
      if (revision) params.set("v", revision);
      return `/api/lists/items?${params}`;
    },
    [list, revision],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    pageUrl,
    itemKey,
    revision,
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [removing, startTransition] = useTransition();

  if (items.length === 0 && !hasMore) {
    return (
      <Empty
        icon={ListChecks}
        title="No items yet"
        description="Add items to this list with Add items."
      />
    );
  }

  const all = items.length > 0 && items.every((item) => selected.has(item.uri));
  const selectedItems = items.filter((item) => selected.has(item.uri));
  const isEndorsementList = kind === "Endorsements";
  const deletableCount = isEndorsementList
    ? selectedItems.filter(
        (item) =>
          item.kind === "endorsement" &&
          didOfUri(item.uri) === repo &&
          item.uri.includes("/app.certified.badge.award/"),
      ).length
    : 0;
  const nonDeletableCount = selected.size - deletableCount;
  const toggle = (uri: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(uri);
      else next.delete(uri);
      return next;
    });

  const removeSelected = () => {
    if (removing || selected.size === 0) return;
    const uris = [...selected];
    startTransition(async () => {
      const result = await listActions.removeListItems(repo, rkey, uris).catch(() => ({
        ok: false as const,
        message: "We couldn't confirm whether items were removed. Reload to check.",
      }));
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setSelected(new Set());
      toast(
        result.removed === 1
          ? "Removed 1 item from list"
          : `Removed ${result.removed} items from list`,
      );
      router.refresh();
    });
  };

  const removeAndDeleteSelected = () => {
    if (removing || deletableCount === 0) return;
    const payload = selectedItems.map((item) => ({
      uri: item.uri,
      ...(item.kind === "endorsement" && item.subject ? { subjectDid: item.subject.did } : {}),
    }));
    startTransition(async () => {
      const result = await listActions
        .removeAndDeleteEndorsements(repo, rkey, payload)
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the endorsements were deleted. Reload to check.",
        }));
      setConfirmDelete(false);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setSelected(new Set());
      toast(
        result.deleted === 1
          ? "Removed and deleted 1 endorsement"
          : `Removed and deleted ${result.deleted} endorsements`,
        result.indexed ? undefined : { description: "It may take a moment to update." },
      );
      router.refresh();
    });
  };

  return (
    <div className="stack">
      <Card variant="panel" className="work-table-card">
        <div className="manage-list-panel-bar">
          <Checkbox
            label={all ? "All selected" : "Select all"}
            checked={all}
            disabled={removing}
            onChange={(event) =>
              setSelected(event.currentTarget.checked ? new Set(items.map(itemKey)) : new Set())
            }
          />
          <div className="manage-list-panel-actions">
            <Button
              variant="secondary"
              size="sm"
              loading={removing && !confirmDelete}
              disabled={selected.size === 0 || removing}
              onClick={removeSelected}
            >
              {selected.size > 0 ? `Remove from list (${selected.size})` : "Remove from list"}
            </Button>
            {isEndorsementList && (
              <Button
                variant="destructive"
                size="sm"
                loading={removing && confirmDelete}
                disabled={deletableCount === 0 || removing}
                onClick={() => setConfirmDelete(true)}
              >
                {deletableCount > 0 ? `Remove and delete (${deletableCount})` : "Remove and delete"}
              </Button>
            )}
          </div>
        </div>
        <div className="manage-list-panel-rows">
          <ListItemRows
            items={items}
            ownerDid={repo}
            start={(item) => (
              <Checkbox
                label={<span className="visually-hidden">Select {itemName(item)}</span>}
                checked={selected.has(item.uri)}
                disabled={removing}
                onChange={(event) => toggle(item.uri, event.target.checked)}
              />
            )}
          />
        </div>
      </Card>
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
      {isEndorsementList && (
        <ResponsiveDialog
          open={confirmDelete}
          onClose={() => {
            if (!removing) setConfirmDelete(false);
          }}
          title={
            deletableCount === 1
              ? "Remove and delete this endorsement?"
              : `Remove and delete ${deletableCount} endorsements?`
          }
          description={
            nonDeletableCount > 0
              ? `${deletableCount} of your endorsements will be removed from this list and permanently deleted. ${nonDeletableCount} from other accounts will only be removed from this list. This can't be undone.`
              : "Selected endorsements will be removed from this list and permanently deleted from your account. This can't be undone."
          }
          size="sm"
          footer={
            <>
              <Button
                variant="secondary"
                disabled={removing}
                onClick={() => setConfirmDelete(false)}
              >
                Cancel
              </Button>
              <Button variant="destructive" loading={removing} onClick={removeAndDeleteSelected}>
                Remove and delete
              </Button>
            </>
          }
        />
      )}
    </div>
  );
}
