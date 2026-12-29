"use client";

// A list's items in the workspace, to pick some and remove them: a checkbox
// per item, Select all, Remove from list (and, on endorsement lists, Remove
// and delete). More items load a page at a time, as on the profile.

import { Button, Card, Checkbox, ResponsiveDialog } from "@hypercerts-org/ui-react";
import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";
import * as listActions from "@/actions/list";
import { ListChecks } from "@/components/icons";
import { ListItemRows } from "@/components/lists/list-items";
import { Empty } from "@/components/ui/empty";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import { getActorName, getPluralForm } from "@/lib/format";
import { getDidFromUri } from "@/lib/records/at-uri";
import { getListItemKey, MAX_DELETED_ENDORSEMENTS } from "@/lib/records/lists";
import type { ListItem, Page } from "@/server/hypercerts/views";

/** What a checkbox calls an item, for screen readers. */
function getListItemName(item: ListItem): string {
  switch (item.kind) {
    case "account":
      return getActorName(item.actor);
    case "project":
      return item.project.title;
    case "activity":
      return item.activity.title;
    case "endorsement":
      return `${getActorName(item.issuer)}'s endorsement`;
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
    getListItemKey,
    revision,
  );
  const [selection, setSelection] = useState<{
    revision: string | undefined;
    uris: ReadonlySet<string>;
  }>({ revision, uris: new Set() });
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

  const rawSelected = selection.revision === revision ? selection.uris : new Set<string>();
  const selectedItems = items.filter((item) => rawSelected.has(item.uri));
  const selected = new Set(selectedItems.map((item) => item.uri));
  const all = items.length > 0 && items.every((item) => selected.has(item.uri));
  const isEndorsementList = kind === "Endorsements";
  const deletableCount = isEndorsementList
    ? selectedItems.filter(
        (item) =>
          item.kind === "endorsement" &&
          getDidFromUri(item.uri) === repo &&
          item.uri.includes("/app.certified.badge.award/"),
      ).length
    : 0;
  const nonDeletableCount = selected.size - deletableCount;
  const toggle = (uri: string, on: boolean) =>
    setSelection((prev) => {
      const next = new Set(prev.revision === revision ? prev.uris : undefined);
      if (on) next.add(uri);
      else next.delete(uri);
      return { revision, uris: next };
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
      setSelection({ revision, uris: new Set() });
      toast(
        `Removed ${result.removed} ${getPluralForm(result.removed, "item", "items")} from list`,
      );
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
      setSelection({ revision, uris: new Set() });
      toast(
        `Removed and deleted ${result.deleted} ${getPluralForm(result.deleted, "endorsement", "endorsements")}`,
        result.indexed ? undefined : { description: "It may take a moment to update." },
      );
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
              setSelection({
                revision,
                uris: event.currentTarget.checked ? new Set(items.map(getListItemKey)) : new Set(),
              })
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
                onClick={() => {
                  if (selected.size > MAX_DELETED_ENDORSEMENTS)
                    toast.error(`Select at most ${MAX_DELETED_ENDORSEMENTS} to delete at a time.`);
                  else setConfirmDelete(true);
                }}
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
                label={<span className="visually-hidden">Select {getListItemName(item)}</span>}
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
          open={confirmDelete && deletableCount > 0}
          onClose={() => {
            if (!removing) setConfirmDelete(false);
          }}
          title={getPluralForm(
            deletableCount,
            "Remove and delete this endorsement?",
            `Remove and delete ${deletableCount} endorsements?`,
          )}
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
