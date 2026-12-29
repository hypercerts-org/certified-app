// Explore's state lives in its address, so a search or a view can be shared:
// the tab is the path (/explore/projects), the rest is the query string:
// q (search), sort=oldest, type=people|organizations (accounts), list=featured
// and view=gallery. Defaults are left out. Shared by the server and the browser.

import { getFirstParam } from "@/lib/records/validate";
import type { AccountType, ExploreSort } from "@/server/hypercerts/queries";

export type ExploreKind = "projects" | "accounts";
export type ExploreView = "list" | "gallery";

export type ExploreState = {
  query: string;
  sort: ExploreSort;
  type: AccountType;
  featured: boolean;
  view: ExploreView;
};

type Params = Record<string, string | string[] | undefined>;

export function parseExploreState(params: Params): ExploreState {
  const type = getFirstParam(params.type);
  return {
    query: (getFirstParam(params.q) ?? "").trim().slice(0, 100),
    sort: getFirstParam(params.sort) === "oldest" ? "oldest" : "newest",
    type: type === "people" || type === "organizations" ? type : "all",
    featured: getFirstParam(params.list) === "featured",
    view: getFirstParam(params.view) === "list" ? "list" : "gallery",
  };
}

/** The query string for this state ("" or "?q=…"), with `patch` applied. */
export function getExploreSearch(state: ExploreState, patch: Partial<ExploreState> = {}): string {
  const next = { ...state, ...patch };
  const params = new URLSearchParams();
  if (next.query) params.set("q", next.query);
  if (next.sort !== "newest") params.set("sort", next.sort);
  if (next.type !== "all") params.set("type", next.type);
  if (next.featured) params.set("list", "featured");
  if (next.view !== "gallery") params.set("view", next.view);
  const search = params.toString();
  return search ? `?${search}` : "";
}

export function getExploreHref(kind: ExploreKind | "all", search = ""): string {
  return `${kind === "all" ? "/explore" : `/explore/${kind}`}${search}`;
}
