"use client";

import { Folder, SearchX, SquareCheckBig, Users } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { Empty } from "@/components/empty";
import {
  type ExploreItem,
  ExploreItems,
  type ExploreSortColumn,
  type ExploreSortDirection,
  exploreKey,
} from "@/components/explore-items";
import { LoadMoreFooter } from "@/components/load-more-footer";
import { type ExploreKind, type ExploreState, exploreSearch } from "@/lib/explore-state";
import { nameOf } from "@/lib/format";
import type { ExploreAccount, ExploreProject, Page } from "@/lib/hypercerts/views";
import { useCursorPages } from "@/lib/use-cursor-pages";

function compareNullableText(
  a: string | null,
  b: string | null,
  dir: ExploreSortDirection,
): number {
  const av = a?.trim() ?? "";
  const bv = b?.trim() ?? "";
  if (!av && !bv) return 0;
  if (!av) return 1;
  if (!bv) return -1;
  const cmp = av.localeCompare(bv, undefined, { sensitivity: "base" });
  return dir === "asc" ? cmp : -cmp;
}

function compareNullableNumber(
  a: number | null,
  b: number | null,
  dir: ExploreSortDirection,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (a === b) return 0;
  return dir === "desc" ? b - a : a - b;
}

function isoToMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * One of Explore's lists in full, with Load more. Gallery is the default (matching
 * the Projects page), and List view supports interactive column-header sorting.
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
  const [sortColumn, setSortColumn] = useState<ExploreSortColumn>("date");
  const [sortDirection, setSortDirection] = useState<ExploreSortDirection>(
    state.sort === "oldest" ? "asc" : "desc",
  );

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

  const toggleSort = useCallback(
    (column: ExploreSortColumn) => {
      if (sortColumn === column) {
        setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
        return;
      }
      setSortColumn(column);
      setSortDirection(column === "date" ? "desc" : "asc");
    },
    [sortColumn],
  );

  const displayItems = useMemo(() => {
    if (view !== "list") return items;
    if (kind === "projects") {
      const copy = [...(items as ExploreProject[])];
      copy.sort((a, b) => {
        switch (sortColumn) {
          case "name":
            return compareNullableText(a.title, b.title, sortDirection);
          case "owner":
            return (
              compareNullableText(nameOf(a.author), nameOf(b.author), sortDirection) ||
              compareNullableText(a.title, b.title, "asc")
            );
          case "meta":
            return (
              compareNullableText(a.location, b.location, sortDirection) ||
              compareNullableText(a.title, b.title, "asc")
            );
          default:
            return (
              compareNullableNumber(
                isoToMs(a.age?.iso ?? a.createdAtIso),
                isoToMs(b.age?.iso ?? b.createdAtIso),
                sortDirection,
              ) || compareNullableText(a.title, b.title, "asc")
            );
        }
      });
      return copy;
    }
    if (kind === "accounts") {
      const copy = [...(items as ExploreAccount[])];
      copy.sort((a, b) => {
        switch (sortColumn) {
          case "name":
            return compareNullableText(nameOf(a), nameOf(b), sortDirection);
          case "meta":
            return (
              compareNullableText(a.handle, b.handle, sortDirection) ||
              compareNullableText(nameOf(a), nameOf(b), "asc")
            );
          default:
            return (
              compareNullableNumber(isoToMs(a.age?.iso), isoToMs(b.age?.iso), sortDirection) ||
              compareNullableText(nameOf(a), nameOf(b), "asc")
            );
        }
      });
      return copy;
    }
    return items;
  }, [items, kind, view, sortColumn, sortDirection]);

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
      <ExploreItems
        kind={kind}
        items={displayItems}
        view={view}
        sort={
          kind === "projects" || kind === "accounts"
            ? { column: sortColumn, direction: sortDirection, onSort: toggleSort }
            : undefined
        }
      />
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}
