"use client";

// Hook behind every "Load more" list: the server's first page, then later pages
// by cursor.

import { useInfiniteQuery } from "@tanstack/react-query";
import { fetchJson, HttpError, queryKeys } from "@/lib/query-keys";
import type { Page } from "@/server/hypercerts/views";

// Cursor pagination on the client. The first page is the server's: it comes in
// as `initial`, so when the page is refreshed (after a write, say) the list
// shows the new first page. TanStack Query holds only the pages loaded since
// ("Load more"), from a cacheable GET route handler, kept for back and forward
// navigation; they continue from the first page's cursor, so a first page
// with a new cursor starts them afresh. Items are deduplicated by keyOf (a
// record URI or DID) because pages read at different moments can overlap when
// new records are indexed in between.
export function useCursorPages<T>(
  initial: Page<T>,
  pageUrl: (cursor: string) => string,
  keyOf: (item: T) => string,
  revision?: string,
) {
  const query = useInfiniteQuery({
    queryKey: queryKeys.cursorPages(pageUrl(""), initial.cursor, revision ?? null),
    queryFn: ({ pageParam, signal }) => fetchJson<Page<T>>(pageUrl(pageParam), { signal }),
    initialPageParam: initial.cursor ?? "",
    getNextPageParam: (last) => last.cursor ?? undefined,
    // Nothing is fetched until Load more asks for it.
    enabled: false,
    staleTime: "static",
  });

  const seen = new Set<string>();
  const items = [initial, ...(query.data?.pages ?? [])]
    .flatMap((page) => page.items)
    .filter((item) => {
      const key = keyOf(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const expired = query.error instanceof HttpError && query.error.status === 409;
  return {
    items,
    hasMore: !expired && (query.data ? query.hasNextPage : initial.cursor != null),
    loading: query.isFetching,
    error: expired
      ? "This list changed. Reload the page to start again."
      : query.isError
        ? query.error.message
        : null,
    // The first call loads the page after the server's; later ones continue.
    loadMore: () => void (query.data ? query.fetchNextPage() : query.refetch()),
  };
}
