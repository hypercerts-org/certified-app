"use client";

import { Folder, SearchX, SquareCheckBig, Users } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { Empty } from "@/components/empty";
import { type ExploreItem, ExploreItems, exploreKey } from "@/components/explore-items";
import { LoadMoreFooter } from "@/components/load-more-footer";
import { type ExploreKind, type ExploreState, exploreSearch } from "@/lib/explore-state";
import type { Page } from "@/lib/hypercerts/views";
import { useCursorPages } from "@/lib/use-cursor-pages";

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

  const search = exploreSearch(state, { view: "gallery" });
  const nextPageUrl = useCallback(
    (cursor: string) =>
      `/api/explore${search || "?"}${search ? "&" : ""}${new URLSearchParams({ kind, cursor })}`,
    [kind, search],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    nextPageUrl,
    exploreKey,
  );

  if (items.length === 0) {
    const icon = state.query
      ? SearchX
      : kind === "activities"
        ? SquareCheckBig
        : kind === "projects"
          ? Folder
          : Users;
    return <Empty icon={icon} title={empty} />;
  }
  return (
    <div className="stack">
      <ExploreItems kind={kind} items={items} view={view} />
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}
