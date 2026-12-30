"use client";

// A list's items, a page at a time: the first rendered on the server, the
// rest loaded with "Load more" from /api/lists/items.

import { ListChecks } from "@hypercerts-org/ui-react/icons";
import { ListItemRows } from "@/components/lists/list-items";
import { Empty } from "@/components/ui/empty";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useListItemPages } from "@/hooks/use-list-item-pages";
import { getDidFromUri } from "@/lib/records/at-uri";
import type { AtUri } from "@/lib/records/identifiers";
import type { ListItem, Page } from "@/server/hypercerts/views";

export function ListItemList({ list, initial }: { list: AtUri; initial: Page<ListItem> }) {
  const { items, hasMore, loading, error, loadMore } = useListItemPages(list, initial);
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
