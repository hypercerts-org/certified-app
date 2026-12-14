import "server-only";

import { type ExploreKind, type ExploreState, exploreFrom } from "@/lib/explore-state";
import {
  EXPLORE_PAGE,
  type ExploreItem,
  exploreAccounts,
  exploreFeatured,
  exploreProjects,
} from "@/lib/hypercerts/queries";
import type { Page } from "@/lib/hypercerts/views";

export { exploreFrom };

export function explorePreview<K extends ExploreKind>(kind: K, query: string, rows: number) {
  return explorePage(kind, exploreFrom({ q: query }), undefined, rows);
}

/**
 * A page of one of Explore's lists. Featured pages by position (its cursor is
 * an offset); a search leaves Featured for the whole network. Search previews
 * rank the same page as full results before taking the first few rows.
 */
export function explorePage<K extends ExploreKind>(
  kind: K,
  state: ExploreState,
  cursor?: string,
  previewRows?: number,
): Promise<Page<ExploreItem<K>>>;
export function explorePage(
  kind: ExploreKind,
  state: ExploreState,
  cursor?: string,
  previewRows?: number,
) {
  if (state.featured && !state.query) {
    const offset = Math.max(0, Number.parseInt(cursor ?? "0", 10) || 0);
    return exploreFeatured(kind, offset, EXPLORE_PAGE, state.sort);
  }
  const options = {
    query: state.query || undefined,
    sort: state.sort,
    cursor,
    limit: state.query ? EXPLORE_PAGE : (previewRows ?? EXPLORE_PAGE),
    rankByRelevance: !!state.query && state.sort === "newest",
  };
  if (kind === "projects") return exploreProjects(options, previewRows);
  return exploreAccounts({ ...options, type: state.type }, previewRows);
}
