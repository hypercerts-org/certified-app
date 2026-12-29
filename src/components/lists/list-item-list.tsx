"use client";

// A list's items, a page at a time: the first rendered on the server, the
// rest loaded with "Load more" from /api/lists/items.

import { useCallback } from "react";
import { ListChecks } from "@/components/icons";
import { ListItemRows } from "@/components/lists/list-items";
import { Empty } from "@/components/ui/empty";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import { getDidFromUri } from "@/lib/records/at-uri";
import { getListItemKey } from "@/lib/records/lists";
import type { ListItem, Page } from "@/server/hypercerts/views";

export function ListItemList({ list, initial }: { list: string; initial: Page<ListItem> }) {
  const pageUrl = useCallback(
    (cursor: string) => `/api/lists/items?${new URLSearchParams({ list, cursor })}`,
    [list],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    pageUrl,
    getListItemKey,
  );
  if (items.length === 0 && !hasMore) {
    return <Empty icon={ListChecks} title="No items yet" description="This list is empty." />;
  }
  return (
    <div className="stack">
      <ListItemRows items={items} ownerDid={getDidFromUri(list)} />
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}
