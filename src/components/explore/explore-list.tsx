"use client";

// One full Explore list, as a gallery or rows, with Load more.

import { Folder, SearchX, Users } from "@hypercerts-org/ui-react/icons";
import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import {
  type ExploreItem,
  ExploreItems,
  getExploreItemKey,
} from "@/components/explore/explore-items";
import { Empty } from "@/components/ui/empty";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import {
  type ExploreKind,
  type ExploreState,
  getExploreSearch,
} from "@/lib/navigation/explore-state";
import type { Page } from "@/server/hypercerts/views";

/**
 * One of Explore's lists in full, with Load more. Gallery is the default
 * (matching the Projects page), switching to List view without re-fetching.
 */
export function ExploreList({
  kind,
  state,
  initial,
  empty,
}: {
  kind: ExploreKind;
  state: ExploreState;
  initial: Page<ExploreItem>;
  empty: string;
}) {
  const view = useSearchParams().get("view") === "list" ? "list" : "gallery";

  const search = getExploreSearch(state, { view: "gallery" });
  const nextPageUrl = useCallback(
    (cursor: string) =>
      `/api/explore${search || "?"}${search ? "&" : ""}${new URLSearchParams({ kind, cursor })}`,
    [kind, search],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    nextPageUrl,
    getExploreItemKey,
  );

  if (items.length === 0) {
    const icon = state.query ? SearchX : kind === "projects" ? Folder : Users;
    return <Empty icon={icon} title={empty} />;
  }
  return (
    <div className="stack">
      <ExploreItems kind={kind} items={items} view={view} />
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}
