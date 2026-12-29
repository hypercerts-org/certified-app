"use client";

// Hook behind a list's items, on its page and in the workspace: the server's
// first page, then more from /api/lists/items.

import { useCursorPages } from "@/hooks/use-cursor-pages";
import { getListItemKey } from "@/lib/records/lists";
import type { ListItem, Page } from "@/server/hypercerts/views";

/** The items of `list` (its AT-URI), read anew when `revision` (the list's version) changes. */
export function useListItemPages(list: string, initial: Page<ListItem>, revision?: string) {
  const pageUrl = (cursor: string) => `/api/lists/items?${new URLSearchParams({ list, cursor })}`;
  return useCursorPages(initial, pageUrl, getListItemKey, revision);
}
