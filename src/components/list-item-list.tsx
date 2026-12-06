"use client";

// A list's items, a page at a time: the first rendered on the server, the
// rest loaded with "Load more" from /api/lists/items.

import { ListChecks } from "lucide-react";
import { useCallback } from "react";
import { Empty } from "@/components/empty";
import { ListItemRows } from "@/components/list-items";
import { LoadMoreFooter } from "@/components/load-more-footer";
import type { ListItem, Page } from "@/lib/hypercerts/views";
import { useCursorPages } from "@/lib/use-cursor-pages";
import { didOfUri } from "@/lib/validate";

const itemKey = (item: ListItem) => item.uri;

export function ListItemList({ list, initial }: { list: string; initial: Page<ListItem> }) {
  const pageUrl = useCallback(
    (cursor: string) => `/api/lists/items?${new URLSearchParams({ list, cursor })}`,
    [list],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(initial, pageUrl, itemKey);
  if (items.length === 0 && !hasMore) {
    return <Empty icon={ListChecks} title="No items yet" description="This list is empty." />;
  }
  return (
    <div className="stack">
      <ListItemRows items={items} ownerDid={didOfUri(list)} />
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}
