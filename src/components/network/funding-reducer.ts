// Reducer and URL state helpers for /funding's FundingExplorer.

import {
  type DecodedFundingDataset,
  DEFAULT_CONFIRM_ROLES,
  type FundingProvenance,
  type FundingTimeRange,
  type FundingViewTab,
} from "@/lib/network/funding-types";
import { isAtUri, isDid } from "@/lib/validate";

const RECEIPT_PAGE_SIZE = 60;
const MAX_URL_QUERY_CHARS = 120;

type ExplorerState = {
  view: FundingViewTab;
  roles: Set<FundingProvenance>;
  platforms: Set<string>;
  currency: string;
  range: FundingTimeRange;
  query: string;
  projectUri: string | null;
  actorKey: string | null;
  inspectedProjectUri: string | null;
  receiptLimit: number;
  hydrated: boolean;
};

type ExplorerAction =
  | { type: "hydrate"; defaultCurrency: string; patch: Partial<ExplorerState> }
  | { type: "setView"; view: FundingViewTab }
  | { type: "setCurrency"; currency: string }
  | { type: "setRange"; range: FundingTimeRange }
  | { type: "setQuery"; query: string }
  | { type: "toggleRole"; role: FundingProvenance }
  | { type: "togglePlatform"; did: string; allPlatformDids: readonly string[] }
  | { type: "resetConfirm" }
  | { type: "inspectProject"; uri: string }
  | { type: "filterProject"; uri: string | null }
  | { type: "filterActor"; key: string | null }
  | { type: "loadMoreReceipts" };

export function initialExplorerState(defaultCurrency: string): ExplorerState {
  return {
    view: "projects",
    roles: new Set(DEFAULT_CONFIRM_ROLES),
    platforms: new Set<string>(),
    currency: defaultCurrency,
    range: "all",
    query: "",
    projectUri: null,
    actorKey: null,
    inspectedProjectUri: null,
    receiptLimit: RECEIPT_PAGE_SIZE,
    hydrated: false,
  };
}

export function fundingExplorerReducer(
  state: ExplorerState,
  action: ExplorerAction,
): ExplorerState {
  switch (action.type) {
    case "hydrate":
      return {
        ...state,
        view: "projects",
        currency: action.defaultCurrency,
        range: "all",
        query: "",
        projectUri: null,
        actorKey: null,
        receiptLimit: RECEIPT_PAGE_SIZE,
        ...action.patch,
        hydrated: true,
      };
    case "setView":
      return { ...state, view: action.view };
    case "setCurrency":
      return { ...state, currency: action.currency, receiptLimit: RECEIPT_PAGE_SIZE };
    case "setRange":
      return { ...state, range: action.range, receiptLimit: RECEIPT_PAGE_SIZE };
    case "setQuery":
      return { ...state, query: action.query, receiptLimit: RECEIPT_PAGE_SIZE };
    case "toggleRole": {
      const next = new Set(state.roles);
      if (next.has(action.role)) {
        if (next.size <= 1) return state;
        next.delete(action.role);
      } else {
        next.add(action.role);
      }
      return { ...state, roles: next, receiptLimit: RECEIPT_PAGE_SIZE };
    }
    case "togglePlatform": {
      const { did, allPlatformDids } = action;
      const activeSet = state.roles.has("platform")
        ? state.platforms.size === 0
          ? new Set(allPlatformDids)
          : new Set(state.platforms)
        : new Set<string>();

      if (activeSet.has(did)) activeSet.delete(did);
      else activeSet.add(did);

      const nextRoles = new Set(state.roles);
      if (activeSet.size === 0) {
        if (nextRoles.size <= 1 && nextRoles.has("platform")) return state;
        nextRoles.delete("platform");
        return {
          ...state,
          roles: nextRoles,
          platforms: new Set(),
          receiptLimit: RECEIPT_PAGE_SIZE,
        };
      }

      nextRoles.add("platform");
      const allSelected = allPlatformDids.every((id) => activeSet.has(id));
      return {
        ...state,
        roles: nextRoles,
        platforms: allSelected ? new Set() : activeSet,
        receiptLimit: RECEIPT_PAGE_SIZE,
      };
    }
    case "resetConfirm":
      return {
        ...state,
        roles: new Set(DEFAULT_CONFIRM_ROLES),
        platforms: new Set(),
        receiptLimit: RECEIPT_PAGE_SIZE,
      };
    case "inspectProject":
      return { ...state, inspectedProjectUri: action.uri };
    case "filterProject":
      return {
        ...state,
        projectUri: action.uri,
        inspectedProjectUri: action.uri ?? state.inspectedProjectUri,
        view: action.uri ? "receipts" : state.view,
        receiptLimit: RECEIPT_PAGE_SIZE,
      };
    case "filterActor":
      return {
        ...state,
        actorKey: action.key,
        view: action.key ? "receipts" : state.view,
        receiptLimit: RECEIPT_PAGE_SIZE,
      };
    case "loadMoreReceipts":
      return { ...state, receiptLimit: state.receiptLimit + RECEIPT_PAGE_SIZE };
  }
}

export function parseFundingUrlParams(
  search: string,
  decoded: DecodedFundingDataset,
): Partial<ExplorerState> {
  const params = new URLSearchParams(search);
  const patch: Partial<ExplorerState> = {};
  const v = params.get("view");
  if (
    v === "projects" ||
    v === "accounts" ||
    v === "flow" ||
    v === "timeline" ||
    v === "receipts"
  ) {
    patch.view = v;
  }
  const cur = params.get("currency")?.trim().toUpperCase();
  if (cur && decoded.currencies.includes(cur)) patch.currency = cur;
  const r = params.get("range");
  if (r === "all" || r === "90d" || r === "30d") patch.range = r;
  const q = params.get("q");
  if (q) patch.query = q.slice(0, MAX_URL_QUERY_CHARS);
  const proj = params.get("project");
  if (proj && isAtUri(proj) && decoded.projectByUri.has(proj)) {
    patch.projectUri = proj;
    patch.inspectedProjectUri = proj;
    if (!patch.view) patch.view = "receipts";
  }
  const actor = params.get("actor");
  if (actor && isDid(actor) && decoded.actorByDid.has(actor)) {
    patch.actorKey = actor;
    if (!patch.view) patch.view = "receipts";
  }
  return patch;
}

export function buildFundingUrlQuery(
  state: Pick<ExplorerState, "view" | "currency" | "range" | "query" | "projectUri" | "actorKey">,
  defaultCurrency: string,
): string {
  const params = new URLSearchParams();
  if (state.view !== "projects") params.set("view", state.view);
  if (state.currency !== defaultCurrency) params.set("currency", state.currency);
  if (state.range !== "all") params.set("range", state.range);
  if (state.query.trim()) params.set("q", state.query.trim());
  if (state.projectUri) params.set("project", state.projectUri);
  if (state.actorKey && isDid(state.actorKey)) params.set("actor", state.actorKey);
  return params.toString();
}
