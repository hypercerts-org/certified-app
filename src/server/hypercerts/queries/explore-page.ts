// One page of an Explore list, whichever kind is asked for.

import "server-only";

import {
  type ExploreKind,
  type ExploreState,
  parseExploreState,
} from "@/lib/navigation/explore-state";
import {
  EXPLORE_PAGE,
  type ExploreItem,
  getExploreAccounts,
  getExploreFeatured,
  getExploreProjects,
} from "@/server/hypercerts/queries";
import type { Page } from "@/server/hypercerts/views";

export { parseExploreState };

export function getExplorePreview<K extends ExploreKind>(kind: K, query: string, rows: number) {
  return getExplorePage(kind, parseExploreState({ q: query }), undefined, rows);
}

/**
 * A page of one of Explore's lists. Featured pages by position (its cursor is
 * an offset); a search leaves Featured for the whole network. The API ranks
 * across pages, so previews only need the rows they show.
 */
export function getExplorePage<K extends ExploreKind>(
  kind: K,
  state: ExploreState,
  cursor?: string,
  previewRows?: number,
): Promise<Page<ExploreItem<K>>>;
export function getExplorePage(
  kind: ExploreKind,
  state: ExploreState,
  cursor?: string,
  previewRows?: number,
) {
  if (state.featured && !state.query) {
    const offset = Math.max(0, Number.parseInt(cursor ?? "0", 10) || 0);
    return getExploreFeatured(kind, offset, EXPLORE_PAGE, state.sort);
  }
  const options = {
    query: state.query || undefined,
    sort: state.sort,
    cursor,
    limit: previewRows ?? EXPLORE_PAGE,
  };
  if (kind === "projects") return getExploreProjects(options);
  return getExploreAccounts({ ...options, type: state.type });
}
