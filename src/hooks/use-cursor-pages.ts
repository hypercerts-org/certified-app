"use client";

// Hook behind every "Load more" list: the server's first page, then later pages
// by cursor.

import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useMemo } from "react";
import { fetchJson, HttpError, queryKeys } from "@/lib/query-keys";
import type { Page } from "@/server/hypercerts/views";

// Cursor pagination on the client. The first page is the server's: it comes in
// as `initial`, so when the page is refreshed (after a write, say) the list
// shows the new first page. TanStack Query holds only the pages loaded since
// ("Load more"), kept for back and forward navigation by default.
// They continue from the first page's cursor, so a first page
// with a new cursor starts them afresh. Items are deduplicated by keyOf (a
// record URI or DID) because pages read at different moments can overlap when
// new records are indexed in between.
export function useCursorPages<T, Extra = unknown>(
  initial: Page<T> & Extra,
  pageUrl: (cursor: string) => string,
  keyOf: (item: T) => string,
  revision?: string,
  retention: "navigation" | "visit" = "navigation",
) {
  const client = useQueryClient();
  const baseUrl = pageUrl("");
  const queryKey = useMemo(
    () => queryKeys.cursorPages(baseUrl, initial.cursor, revision ?? null),
    [baseUrl, initial.cursor, revision],
  );
  // Back can restore a hidden Next.js Activity without a fresh server revision.
  // Drop permission-bearing pages and cancel pending reads when the visit ends.
  useLayoutEffect(() => {
    if (retention === "visit") {
      return () => {
        void client.resetQueries({ queryKey, exact: true });
      };
    }
  }, [client, queryKey, retention]);

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => fetchJson<Page<T> & Extra>(pageUrl(pageParam), { signal }),
    initialPageParam: initial.cursor ?? "",
    getNextPageParam: (last) => last.cursor ?? undefined,
    // Nothing is fetched until Load more asks for it.
    enabled: false,
    staleTime: "static",
  });

  const seen = new Set<string>();
  const pages = [initial, ...(query.data?.pages ?? [])];
  const items = pages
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
    /** The pages themselves, for what else they carry. */
    pages,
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
