// Shared TanStack Query keys and `queryOptions` factories for client-side
// reads. Keeping keys and fetchers here prevents key drift across components,
// ensures every request forwards `AbortSignal`, and attaches HTTP status codes
// (`HttpError`) so `QueryClient` can skip retrying 4xx responses.

import { infiniteQueryOptions, keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { CommentItem } from "@/lib/comments";
import type {
  NetworkGraphKindSlice,
  WorkspaceTrailItem,
  WorkspaceTrailScope,
} from "@/lib/hypercerts/queries";
import type { ActorCard, Page, PersonRow } from "@/lib/hypercerts/views";
import type { Organization } from "@/lib/organizations";
import type { SearchActorHit, SearchResults } from "@/lib/search";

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

export type LikeEntry = { count: number; likeUri: string | null };
export type LikesBatchResponse = {
  actor: string | null;
  likes: Record<string, LikeEntry>;
};
type ActorListPage = Page<ActorCard> & { total?: number };
export type LikesListPage = Page<ActorCard> & { total: number };
export type RepostEntry = { count: number; repostUri: string | null };
export type RepostsBatchResponse = {
  actor: string | null;
  reposts: Record<string, RepostEntry>;
};
export type RepostsListPage = Page<ActorCard> & { total: number };
export type CommentsBatchResponse = {
  actor: string | null;
  counts: Record<string, number>;
};
export type PlaceHit = { id: string; name: string; lat: number; lng: number };
export type ActorPickerItem = SearchActorHit & { id: string };

/** Canonical query keys for invalidation, cache updates, and deduplication. */
export const queryKeys = {
  myOrganizations: ["me", "organizations"] as const,
  feedbackEmail: ["me", "feedback-email"] as const,
  likesAll: ["likes"] as const,
  likesBatchAll: ["likes", "batch"] as const,
  likesBatch: (subjects: readonly string[]) => ["likes", "batch", ...subjects] as const,
  likesList: (subject: string) => ["likes", "list", subject] as const,
  repostsAll: ["reposts"] as const,
  repostsBatchAll: ["reposts", "batch"] as const,
  repostsBatch: (subjects: readonly string[]) => ["reposts", "batch", ...subjects] as const,
  repostsList: (subject: string) => ["reposts", "list", subject] as const,
  projectFollowersList: (entity: string) => ["project-followers", "list", entity] as const,
  commentsAll: ["comments"] as const,
  commentsBatch: (subjects: readonly string[]) => ["comments", "counts", ...subjects] as const,
  commentThread: (subject: string) => ["comments", "thread", subject] as const,
  sidebarSearch: (query: string) => ["sidebar-search", query] as const,
  actorPicker: (query: string) => ["actor-picker", query] as const,
  placeSearch: (query: string) => ["place-search", query] as const,
  placeName: (lat: number, lng: number) => ["place-name", lat, lng] as const,
  cursorPages: (baseUrl: string, initialCursor: string | null, revision: string | null) =>
    ["pages", baseUrl, initialCursor, revision] as const,
  networkFeed: (
    viewerDid: string,
    excludedParam: string,
    orgQualityParam: string,
    includeUnrated: boolean,
    kindsParam: string,
  ) =>
    [
      "network-feed",
      viewerDid,
      excludedParam,
      orgQualityParam,
      includeUnrated,
      kindsParam,
    ] as const,
  workspaceTrail: (did: string, scope: WorkspaceTrailScope) =>
    ["workspace-trail", did, scope] as const,
  networkGraphKind: (kind: "participation") => ["network-graph", kind] as const,
};

/** On-demand slice of optional `/graph` badge records (`participation`). */
export function networkGraphKindQuery(kind: "participation", enabled: boolean) {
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

/** One initial page of a workspace activity trail for a switched scope tab. */
export function workspaceTrailQuery(did: string, scope: WorkspaceTrailScope) {
  return queryOptions({
    queryKey: queryKeys.workspaceTrail(did, scope),
    queryFn: ({ signal }): Promise<Page<WorkspaceTrailItem>> => {
      const params = new URLSearchParams({ did });
      if (scope !== "all") params.set("scope", scope);
      return fetchJson<Page<WorkspaceTrailItem>>(`/api/workspace-trail?${params.toString()}`, {
        signal,
      });
    },
    staleTime: 60_000,
  });
}

/** The signed-in user's organizations, kept fresh for 5 minutes like the server cache. */
export function myOrganizationsQuery() {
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
export function feedbackEmailQuery() {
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

/** One batched `/api/likes` fetch for up to 50 sorted subject AT-URIs. */
export function likesBatchQuery(subjects: readonly string[]) {
  return queryOptions({
    queryKey: queryKeys.likesBatch(subjects),
    queryFn: async ({ signal }): Promise<LikesBatchResponse> => {
      const params = new URLSearchParams();
      for (const uri of subjects) params.append("subjects", uri);
      return fetchJson<LikesBatchResponse>(`/api/likes?${params.toString()}`, { signal });
    },
    staleTime: 60_000,
  });
}

/**
 * Pages of what route `path` lists for a single subject AT-URI (`?subject=`),
 * each from the previous page's cursor.
 */
function subjectPagesQuery<TPage extends { cursor: string | null }>(
  queryKey: readonly unknown[],
  path: string,
  subject: string,
) {
  return infiniteQueryOptions<TPage, Error>({
    queryKey,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ subject });
      if (typeof pageParam === "string" && pageParam) params.set("cursor", pageParam);
      return fetchJson<TPage>(`${path}?${params.toString()}`, { signal });
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.cursor ?? undefined,
    staleTime: 60_000,
  });
}

/** Paginated list of actors who liked a single subject AT-URI via `/api/likes?subject=`. */
export function likesListQuery(subject: string) {
  return subjectPagesQuery<ActorListPage>(queryKeys.likesList(subject), "/api/likes", subject);
}

/** Paginated list of actors who follow a project AT-URI via `/api/follows?kind=project-followers`. */
export function projectFollowersListQuery(entity: string) {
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

/** One batched `/api/reposts` fetch for up to 50 sorted subject AT-URIs. */
export function repostsBatchQuery(subjects: readonly string[]) {
  return queryOptions({
    queryKey: queryKeys.repostsBatch(subjects),
    queryFn: async ({ signal }): Promise<RepostsBatchResponse> => {
      const params = new URLSearchParams();
      for (const uri of subjects) params.append("subjects", uri);
      return fetchJson<RepostsBatchResponse>(`/api/reposts?${params.toString()}`, { signal });
    },
    staleTime: 60_000,
  });
}

/** Paginated list of actors who reposted a single subject AT-URI via `/api/reposts?subject=`. */
export function repostsListQuery(subject: string) {
  return subjectPagesQuery<ActorListPage>(queryKeys.repostsList(subject), "/api/reposts", subject);
}

/** Groups unseen subject AT-URIs into sorted immutable batches so prior pages stay cache hits. */
export function chunkNewSubjects(
  subjects: readonly string[],
  seen: ReadonlySet<string>,
  batchSize = 50,
): string[][] {
  const added: string[] = [];
  const local = new Set(seen);
  for (const uri of subjects) {
    if (!uri || local.has(uri)) continue;
    local.add(uri);
    added.push(uri);
  }
  if (added.length === 0) return [];
  added.sort();
  const batches: string[][] = [];
  for (let i = 0; i < added.length; i += batchSize) {
    batches.push(added.slice(i, i + batchSize));
  }
  return batches;
}

/** One batched `/api/comments?counts=1` fetch for up to 50 sorted subject AT-URIs. */
export function commentsBatchQuery(subjects: readonly string[]) {
  return queryOptions({
    queryKey: queryKeys.commentsBatch(subjects),
    queryFn: async ({ signal }): Promise<CommentsBatchResponse> => {
      const params = new URLSearchParams({ counts: "1" });
      for (const uri of subjects) params.append("subjects", uri);
      return fetchJson<CommentsBatchResponse>(`/api/comments?${params.toString()}`, { signal });
    },
    staleTime: 60_000,
  });
}

/** Paginated comment thread for a single subject AT-URI via `/api/comments`. */
export function commentThreadQuery(subject: string) {
  return subjectPagesQuery<Page<CommentItem>>(
    queryKeys.commentThread(subject),
    "/api/comments",
    subject,
  );
}

/** Sidebar global search results, keeping previous items visible while typing. */
export function sidebarSearchQuery(query: string, enabled: boolean) {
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
export function actorPickerQuery(query: string, enabled: boolean) {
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
export function placeSearchQuery(query: string, enabled: boolean) {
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
export function placeNameQuery(lat: number, lng: number) {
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
