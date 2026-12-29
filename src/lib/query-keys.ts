// Shared TanStack Query keys and `queryOptions` factories for client-side
// reads. Keeping keys and fetchers here prevents key drift across components,
// ensures every request forwards `AbortSignal`, and attaches HTTP status codes
// (`HttpError`) so `QueryClient` can skip retrying 4xx responses.

import { infiniteQueryOptions, keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { CommentItem } from "@/lib/records/comments";
import type { FeedEngagement, NetworkFeedEntry } from "@/lib/records/feed-grouping";
import type { AtUri, Did } from "@/lib/records/identifiers";
import type { ReactionKind, Reactions } from "@/lib/records/reactions";
import type { Organization } from "@/server/groups/organizations";
import type {
  NetworkGraphKindSlice,
  WorkspaceHistoryItem,
  WorkspaceScope,
} from "@/server/hypercerts/queries";
import type { SearchActorHit, SearchResults } from "@/server/hypercerts/search";
import type { ActorCard, Page, PersonRow } from "@/server/hypercerts/views";

/** Error thrown by `fetchJson` with the HTTP status so retries can skip 4xx. */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message?: string) {
    super(message ?? `Request failed (${status})`);
    this.name = "HttpError";
    this.status = status;
  }
}

/** Fetches JSON from an internal route handler, throwing `HttpError` on non-2xx. */
export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new HttpError(response.status, `${url} failed (${response.status})`);
  }
  return (await response.json()) as T;
}

export type ReactionsBatchResponse = {
  actor: Did | null;
  reactions: Record<string, Reactions>;
};
type ActorListPage = Page<ActorCard> & { total?: number };
export type CommentsBatchResponse = {
  actor: Did | null;
  counts: Record<string, number>;
};
export type PlaceHit = { id: string; name: string; lat: number; lng: number };
export type ActorPickerItem = SearchActorHit & { id: string };

/** Canonical query keys for invalidation, cache updates, and deduplication. */
export const queryKeys = {
  myOrganizations: ["me", "organizations"] as const,
  feedbackEmail: ["me", "feedback-email"] as const,
  reactionsAll: ["reactions"] as const,
  reactionsBatchAll: ["reactions", "batch"] as const,
  reactionsBatch: (subjects: readonly (AtUri | Did)[]) =>
    ["reactions", "batch", ...subjects] as const,
  reactionsList: (subject: AtUri, kind: ReactionKind) =>
    ["reactions", "list", kind, subject] as const,
  projectFollowersList: (entity: Did | AtUri) => ["project-followers", "list", entity] as const,
  commentsAll: ["comments"] as const,
  commentsBatch: (subjects: readonly (AtUri | Did)[]) =>
    ["comments", "counts", ...subjects] as const,
  commentThread: (subject: AtUri) => ["comments", "thread", subject] as const,
  sidebarSearch: (query: string) => ["sidebar-search", query] as const,
  actorPicker: (query: string) => ["actor-picker", query] as const,
  placeSearch: (query: string) => ["place-search", query] as const,
  placeName: (lat: number, lng: number) => ["place-name", lat, lng] as const,
  cursorPages: (baseUrl: string, initialCursor: string | null, revision: string | null) =>
    ["pages", baseUrl, initialCursor, revision] as const,
  networkFeed: (
    viewerDid: Did | null,
    excludedParam: string,
    organizationQualityParam: string,
    includeUnrated: boolean,
    kindsParam: string,
  ) =>
    [
      "network-feed",
      viewerDid,
      excludedParam,
      organizationQualityParam,
      includeUnrated,
      kindsParam,
    ] as const,
  workspaceHistory: (did: Did, scope: WorkspaceScope, scopeKey: string) =>
    ["workspace-history", did, scope, scopeKey] as const,
  networkGraphKind: (kind: "participation") => ["network-graph", kind] as const,
};

/** On-demand slice of optional `/graph` badge records (`participation`). */
export function getNetworkGraphKindQueryOptions(kind: "participation", enabled: boolean) {
  return queryOptions({
    queryKey: queryKeys.networkGraphKind(kind),
    queryFn: ({ signal }): Promise<NetworkGraphKindSlice> =>
      fetchJson<NetworkGraphKindSlice>(`/api/network-graph?kind=${encodeURIComponent(kind)}`, {
        signal,
      }),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/** One initial page of a workspace's history for a switched scope tab. */
export function getWorkspaceHistoryQueryOptions(did: Did, scope: WorkspaceScope, scopeKey: string) {
  return queryOptions({
    queryKey: queryKeys.workspaceHistory(did, scope, scopeKey),
    queryFn: ({ signal }): Promise<Page<WorkspaceHistoryItem>> => {
      const params = new URLSearchParams({ did });
      if (scope !== "all") params.set("scope", scope);
      return fetchJson<Page<WorkspaceHistoryItem>>(`/api/workspace-history?${params.toString()}`, {
        signal,
      });
    },
    staleTime: 60_000,
  });
}

/** The signed-in user's organizations, kept fresh for 5 minutes like the server cache. */
export function getMyOrganizationsQueryOptions() {
  return queryOptions({
    queryKey: queryKeys.myOrganizations,
    queryFn: async ({ signal }): Promise<Organization[]> => {
      const data = await fetchJson<{ organizations: Organization[] }>("/api/me/organizations", {
        signal,
      });
      return data.organizations;
    },
    staleTime: 5 * 60_000,
  });
}

/** Prefill email for the signed-in user's feedback form. */
export function getFeedbackEmailQueryOptions() {
  return queryOptions({
    queryKey: queryKeys.feedbackEmail,
    queryFn: async ({ signal }): Promise<string> => {
      const data = await fetchJson<{ email?: string | null }>("/api/feedback", { signal });
      return typeof data.email === "string" ? data.email.trim() : "";
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Only seed complete batches for the active viewer. Older pages keep their normal fetch. */
export function toFeedBatchData(entries: NetworkFeedEntry[], actor: Did, updatedAt: number) {
  const rows = new Map<string, FeedEngagement>();
  for (const entry of entries) {
    if (entry.kind === "endorsementGroup") continue;
    const { uri, engagement } = entry;
    if (engagement?.viewerDid === actor) rows.set(uri, engagement);
  }
  return { actor, rows, updatedAt };
}

export type FeedBatchData = ReturnType<typeof toFeedBatchData>;

export type EventPage<T> = Page<T> & {
  seed?: { viewer: Did; at: number; rows: [string, FeedEngagement][] };
};

export function toEventBatchData(
  ...seeds: EventPage<unknown>["seed"][]
): FeedBatchData | undefined {
  const first = seeds[0];
  if (!first) return undefined;
  const rows = new Map<string, FeedEngagement>();
  let updatedAt = first.at;
  for (const seed of seeds) {
    if (seed?.viewer !== first.viewer) continue;
    // Loading more must never make older counts appear fresh.
    updatedAt = Math.min(updatedAt, seed.at);
    for (const [uri, row] of seed.rows) {
      if (row.viewerDid === first.viewer && !rows.has(uri)) rows.set(uri, row);
    }
  }
  return { actor: first.viewer, rows, updatedAt };
}

// Another tab can switch accounts or sign out between pages. Check the cookie-derived
// actor before TanStack caches the response under the viewer shown on this page.
async function fetchBatch<T extends ReactionsBatchResponse | CommentsBatchResponse>(
  url: string,
  signal: AbortSignal,
  viewer: string | undefined,
): Promise<T> {
  const batch = await fetchJson<T>(url, { signal });
  if (viewer !== undefined && batch.actor !== viewer) {
    throw new HttpError(409, "Your account changed. Reload the page to continue.");
  }
  return batch;
}

/** One batched `/api/reactions` fetch (likes and reposts) for up to 50 sorted subject AT-URIs. */
export function getReactionsBatchQueryOptions(subjects: readonly AtUri[], feed?: FeedBatchData) {
  const reactions: Record<string, Reactions> = {};
  for (const subject of subjects) {
    const row = feed?.rows.get(subject);
    if (row) reactions[subject] = row.reactions;
  }
  return queryOptions({
    queryKey: queryKeys.reactionsBatch(feed ? [feed.actor, ...subjects] : subjects),
    initialData:
      feed && subjects.every((s) => reactions[s]) ? { actor: feed.actor, reactions } : undefined,
    initialDataUpdatedAt: feed?.updatedAt,
    queryFn: async ({ signal }): Promise<ReactionsBatchResponse> => {
      const params = new URLSearchParams();
      for (const uri of subjects) params.append("subjects", uri);
      return fetchBatch<ReactionsBatchResponse>(`/api/reactions?${params}`, signal, feed?.actor);
    },
    staleTime: 60_000,
  });
}

/**
 * Pages of what route `path` lists for the query `params` (a `subject` and
 * the like), each from the previous page's cursor.
 */
function getCursorPagesQueryOptions<TPage extends { cursor: string | null }>(
  queryKey: readonly unknown[],
  path: string,
  params: Record<string, string>,
) {
  return infiniteQueryOptions<TPage, Error>({
    queryKey,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams(params);
      if (typeof pageParam === "string" && pageParam) query.set("cursor", pageParam);
      return fetchJson<TPage>(`${path}?${query.toString()}`, { signal });
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.cursor ?? undefined,
    staleTime: 60_000,
  });
}

/** Pages of the accounts that liked or reposted `subject`, via `/api/reactions?subject=&kind=`. */
export function getReactorsListQueryOptions(subject: AtUri, kind: ReactionKind) {
  return getCursorPagesQueryOptions<ActorListPage>(
    queryKeys.reactionsList(subject, kind),
    "/api/reactions",
    {
      subject,
      kind,
    },
  );
}

/** Paginated list of actors who follow a project AT-URI via `/api/follows?kind=project-followers`. */
export function getProjectFollowersListQueryOptions(entity: AtUri) {
  return infiniteQueryOptions<ActorListPage, Error>({
    queryKey: queryKeys.projectFollowersList(entity),
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams({ kind: "project-followers", entity });
      if (typeof pageParam === "string" && pageParam) params.set("cursor", pageParam);
      const page = await fetchJson<Page<PersonRow>>(`/api/follows?${params.toString()}`, {
        signal,
      });
      return { items: page.items.map((row) => row.actor), cursor: page.cursor };
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.cursor ?? undefined,
    staleTime: 60_000,
  });
}

/** Groups unseen subject AT-URIs into sorted immutable batches so prior pages stay cache hits. */
export function splitNewSubjects(
  subjects: readonly AtUri[],
  seen: ReadonlySet<AtUri>,
  batchSize = 50,
): AtUri[][] {
  const added: AtUri[] = [];
  const local = new Set(seen);
  for (const uri of subjects) {
    if (!uri || local.has(uri)) continue;
    local.add(uri);
    added.push(uri);
  }
  if (added.length === 0) return [];
  added.sort();
  const batches: AtUri[][] = [];
  for (let i = 0; i < added.length; i += batchSize) {
    batches.push(added.slice(i, i + batchSize));
  }
  return batches;
}

/** One batched `/api/comments?counts=1` fetch for up to 50 sorted subject AT-URIs. */
export function getCommentsBatchQueryOptions(subjects: readonly AtUri[], feed?: FeedBatchData) {
  const counts: Record<string, number> = {};
  for (const subject of subjects) {
    const row = feed?.rows.get(subject);
    if (row) counts[subject] = row.comments;
  }
  return queryOptions({
    queryKey: queryKeys.commentsBatch(feed ? [feed.actor, ...subjects] : subjects),
    initialData:
      feed && subjects.every((s) => s in counts) ? { actor: feed.actor, counts } : undefined,
    initialDataUpdatedAt: feed?.updatedAt,
    queryFn: async ({ signal }): Promise<CommentsBatchResponse> => {
      const params = new URLSearchParams({ counts: "1" });
      for (const uri of subjects) params.append("subjects", uri);
      return fetchBatch<CommentsBatchResponse>(`/api/comments?${params}`, signal, feed?.actor);
    },
    staleTime: 60_000,
  });
}

/** Paginated comment thread for a single subject AT-URI via `/api/comments`. */
export function getCommentThreadQueryOptions(subject: AtUri) {
  return getCursorPagesQueryOptions<Page<CommentItem>>(
    queryKeys.commentThread(subject),
    "/api/comments",
    {
      subject,
    },
  );
}

/** Sidebar global search results, keeping previous items visible while typing. */
export function getSidebarSearchQueryOptions(query: string, enabled: boolean) {
  return queryOptions({
    queryKey: queryKeys.sidebarSearch(query),
    queryFn: ({ signal }) =>
      fetchJson<SearchResults>(`/api/search?q=${encodeURIComponent(query)}`, { signal }),
    enabled,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Account typeahead suggestions for `ActorPicker`. */
export function getActorPickerQueryOptions(query: string, enabled: boolean) {
  return queryOptions({
    queryKey: queryKeys.actorPicker(query),
    queryFn: async ({ signal }): Promise<ActorPickerItem[]> => {
      const params = new URLSearchParams({ q: query, scope: "actors", limit: "6" });
      const data = await fetchJson<{ actors?: SearchActorHit[] }>(`/api/search?${params}`, {
        signal,
      });
      return (data.actors ?? []).map((actor) => ({ ...actor, id: actor.did }));
    },
    enabled,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Place search suggestions for `LocationPicker` (Nominatim via `/api/places`). */
export function getPlaceSearchQueryOptions(query: string, enabled: boolean) {
  return queryOptions({
    queryKey: queryKeys.placeSearch(query),
    queryFn: async ({ signal }): Promise<PlaceHit[]> => {
      const data = await fetchJson<{ places: Omit<PlaceHit, "id">[] }>(
        `/api/places?${new URLSearchParams({ q: query })}`,
        { signal },
      );
      return data.places.map((place, index) => ({ ...place, id: `place-${index}` }));
    },
    enabled,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Reverse-geocode a pinned coordinate into a short place name via `/api/places`. */
export function getPlaceNameQueryOptions(lat: number, lng: number) {
  return queryOptions({
    queryKey: queryKeys.placeName(lat, lng),
    queryFn: async ({ signal }): Promise<string | null> => {
      const data = await fetchJson<{ name: string | null }>(
        `/api/places?${new URLSearchParams({ lat: String(lat), lng: String(lng) })}`,
        { signal },
      );
      return data.name;
    },
    staleTime: 5 * 60_000,
  });
}
