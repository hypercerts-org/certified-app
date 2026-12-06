// Network Explore and Featured discovery queries.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { logError } from "@/lib/log";
import { readPages } from "@/lib/read-pages";
import { matchesAllTerms, rank, selectiveSearchTerms } from "@/lib/search";
import { isDid, isHandle } from "@/lib/validate";
import { tags } from "../cache";
import { didOfSegment } from "./actors";
import {
  awardSubject,
  collectionOf,
  didOf,
  type ExploreAccount,
  type ExploreActivity,
  type ExploreProject,
  type Page,
  toActorCard,
  toAge,
  toExploreActivity,
  toExploreProject,
} from "../views";
import { getActorCards } from "./actors";
import {
  type AtUri,
  api,
  type Did,
  fetchActivitiesByUris,
  fetchCollectionsByUris,
  publicData,
  read,
  withHandles,
  withHandlesIn,
} from "./client";

// Explore
//
// The network's activities, projects and accounts, newest or oldest first,
// listed or searched; and Featured, the projects in Ma Earth's Funding Round 3.

export type ExploreSort = "newest" | "oldest";
export type AccountType = "all" | "people" | "organizations";

export const EXPLORE_PAGE = 24;

const sortDirection = (sort: ExploreSort): "asc" | "desc" => (sort === "oldest" ? "asc" : "desc");

/** Candidate page size per term when fanning out a multi-word query. */
const MULTI_TERM_CANDIDATES = 50;

/**
 * Work around the upstream API treating `search` as a single token (any space
 * currently returns 0 hits). On page 1 of a multi-word query, run the full
 * query plus up to 3 most-selective words in parallel: if upstream ever
 * answers the full query directly, prefer its result + cursor; otherwise merge
 * the term results, keep items matching all query words, and rank by relevance.
 */
async function searchMultiTerm<T>(options: {
  query: string;
  limit: number;
  fetchTerm: (term: string, limit: number) => Promise<{ items: T[]; cursor: string | null }>;
  keyOf: (item: T) => string;
  textOf: (item: T) => { primary: string; secondary?: string };
}): Promise<{ items: T[]; cursor: string | null }> {
  const terms = selectiveSearchTerms(options.query, 3);
  if (terms.length <= 1) {
    return options.fetchTerm(terms[0] ?? options.query, options.limit);
  }
  const candidateLimit = Math.max(options.limit, MULTI_TERM_CANDIDATES);
  const settled = await Promise.allSettled([
    options.fetchTerm(options.query, options.limit),
    ...terms.map((term) => options.fetchTerm(term, candidateLimit)),
  ]);
  const [directResult, ...termResults] = settled;
  if (directResult.status === "fulfilled" && directResult.value.items.length > 0) {
    return directResult.value;
  }
  const fulfilledTerms = termResults.filter(
    (result): result is PromiseFulfilledResult<{ items: T[]; cursor: string | null }> =>
      result.status === "fulfilled",
  );
  if (fulfilledTerms.length === 0) {
    if (directResult.status === "fulfilled") return directResult.value;
    throw directResult.reason;
  }

  const seen = new Set<string>();
  const merged: T[] = [];
  for (const { value: page } of fulfilledTerms) {
    for (const item of page.items) {
      const key = options.keyOf(item);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  const matched = merged.filter((item) => {
    const { primary, secondary } = options.textOf(item);
    return matchesAllTerms(options.query, primary, secondary);
  });
  return {
    items: rank(options.query, matched, options.textOf).slice(0, options.limit),
    cursor: null,
  };
}

export async function exploreActivities(options: {
  query?: string;
  sort: ExploreSort;
  cursor?: string;
  limit: number;
  resolveHandles?: boolean;
}): Promise<Page<ExploreActivity>> {
  "use cache";
  publicData(tags.explore());

  const now = Date.now();
  const sortDir = sortDirection(options.sort);
  const fetchOne = async (term: string, limit: number, cursor?: string) => {
    const { activities, cursor: next } = await api.call(
      org.hypercerts.claim.searchActivities,
      { sortDirection: sortDir, cursor, limit, search: term },
      read(),
    );
    return {
      items: activities.map((activity) => toExploreActivity(activity, now)),
      cursor: next ?? null,
    };
  };

  let result: { items: ExploreActivity[]; cursor: string | null };
  if (!options.query) {
    const { activities, cursor } = await api.call(
      org.hypercerts.claim.listActivities,
      { sortDirection: sortDir, cursor: options.cursor, limit: options.limit },
      read(),
    );
    result = {
      items: activities.map((activity) => toExploreActivity(activity, now)),
      cursor: cursor ?? null,
    };
  } else if (options.cursor) {
    result = await fetchOne(options.query, options.limit, options.cursor);
  } else {
    result = await searchMultiTerm({
      query: options.query,
      limit: options.limit,
      fetchTerm: (term, limit) => fetchOne(term, limit),
      keyOf: (a) => a.uri,
      textOf: (a) => ({ primary: a.title, secondary: a.summary ?? "" }),
    });
  }

  return {
    items:
      options.resolveHandles === false ? result.items : await withHandlesIn(result.items, "author"),
    cursor: result.cursor,
  };
}

export async function exploreProjects(options: {
  query?: string;
  sort: ExploreSort;
  cursor?: string;
  limit: number;
  resolveHandles?: boolean;
}): Promise<Page<ExploreProject>> {
  "use cache";
  publicData(tags.explore());

  const now = Date.now();
  const sortDir = sortDirection(options.sort);
  const fetchOne = async (term: string, limit: number, cursor?: string) => {
    const { collections, cursor: next } = await api.call(
      org.hypercerts.collection.searchCollections,
      { types: ["project"], sortDirection: sortDir, cursor, limit, search: term },
      read(),
    );
    return {
      items: collections.map((collection) => toExploreProject(collection, now)),
      cursor: next ?? null,
    };
  };

  let result: { items: ExploreProject[]; cursor: string | null };
  if (!options.query) {
    const { collections, cursor } = await api.call(
      org.hypercerts.collection.listCollections,
      { types: ["project"], sortDirection: sortDir, cursor: options.cursor, limit: options.limit },
      read(),
    );
    result = {
      items: collections.map((collection) => toExploreProject(collection, now)),
      cursor: cursor ?? null,
    };
  } else if (options.cursor) {
    result = await fetchOne(options.query, options.limit, options.cursor);
  } else {
    result = await searchMultiTerm({
      query: options.query,
      limit: options.limit,
      fetchTerm: (term, limit) => fetchOne(term, limit),
      keyOf: (p) => p.uri,
      textOf: (p) => ({ primary: p.title, secondary: p.summary ?? "" }),
    });
  }

  return {
    items:
      options.resolveHandles === false ? result.items : await withHandlesIn(result.items, "author"),
    cursor: result.cursor,
  };
}

/** An organization asked not to be listed: its page stays reachable, Explore leaves it out. */
type ActorView = org.hypercerts.api.defs.ActorView;
const unlisted = (view: ActorView | null | undefined) =>
  view?.organization?.record.visibility === "unlisted";

/** An account, dated by its profile (or, without one, its organization record). */
function toExploreAccount(view: ActorView, now: number): ExploreAccount {
  const created = view.profile?.record.createdAt ?? view.organization?.record.createdAt;
  return { ...toActorCard(view), age: toAge(created, now) };
}

/** The organization records of these accounts, those that have one. */
async function organizationsOf(dids: string[]): Promise<Map<string, ActorView>> {
  if (dids.length === 0) return new Map();
  const { organizations } = await api.call(
    app.certified.actor.getOrganizations,
    { actors: dids as Did[] },
    read(),
  );
  return new Map(
    organizations.flatMap((result) =>
      result.organization ? [[result.actor, result.organization] as const] : [],
    ),
  );
}

/** A page of profiles (people and organizations alike), with their organization records. */
async function profilePage(options: {
  query?: string;
  sort: ExploreSort;
  cursor?: string;
  limit: number;
}) {
  const params = {
    sortDirection: sortDirection(options.sort),
    cursor: options.cursor,
    limit: options.limit,
  } as const;
  const { profiles, cursor } = options.query
    ? await api.call(
        app.certified.actor.searchProfiles,
        { ...params, search: options.query },
        read(),
      )
    : await api.call(app.certified.actor.listProfiles, params, read());
  const organizations = await organizationsOf(profiles.map((profile) => profile.did));
  return { profiles, organizations, cursor: cursor ?? null };
}

/** How many pages of profiles People reads, at most, to fill one of its own. */
const PEOPLE_READS = 4;

/**
 * Accounts: everyone (profiles, organizations among them), organizations
 * only, or people only. The API lists profiles and organizations but not
 * people, so People reads profiles and leaves the organizations out, reading
 * on (a few pages at most) until it has a page's worth.
 */
export async function exploreAccounts(options: {
  query?: string;
  sort: ExploreSort;
  type: AccountType;
  cursor?: string;
  limit: number;
}): Promise<Page<ExploreAccount>> {
  "use cache";
  publicData(tags.explore());
  const now = Date.now();

  const cleanedQuery = options.query?.trim().replace(/^@/, "");
  if (cleanedQuery && (isDid(cleanedQuery) || isHandle(cleanedQuery)) && !options.cursor) {
    const resolvedDid = isDid(cleanedQuery)
      ? (cleanedQuery as Did)
      : ((await didOfSegment(cleanedQuery).catch((err) => {
          logError("[explore] handle lookup failed", err);
          return null;
        })) as Did | null);
    if (resolvedDid) {
      const res = await api.xrpcSafe(app.certified.actor.getActor, {
        params: { actor: resolvedDid },
        ...read(),
      });
      if (res.success) {
        const view = res.body.actor;
        const exists = Boolean(view.profile || view.organization);
        const isOrg = Boolean(view.organization);
        const matchesType =
          options.type === "all" || (options.type === "organizations" ? isOrg : !isOrg);
        if (exists && matchesType && !unlisted(view)) {
          return {
            items: await withHandles([toExploreAccount(view, now)]),
            cursor: null,
          };
        }
      }
    }
    if (isDid(cleanedQuery)) return { items: [], cursor: null };
  }

  const accountText = (account: ExploreAccount) => ({
    primary: `${account.displayName} ${account.handle ?? ""}`,
    secondary: account.description ?? "",
  });

  if (options.type === "organizations") {
    const sortDir = sortDirection(options.sort);
    const fetchOrgs = async (term: string, limit: number, cursor?: string) => {
      const { actors, cursor: next } = await api.call(
        app.certified.actor.searchOrganizations,
        { sortDirection: sortDir, cursor, limit, search: term },
        read(),
      );
      return {
        items: actors
          .filter((actor) => !unlisted(actor))
          .map((actor) => toExploreAccount(actor, now)),
        cursor: next ?? null,
      };
    };

    let result: { items: ExploreAccount[]; cursor: string | null };
    if (!options.query) {
      const { actors, cursor } = await api.call(
        app.certified.actor.listOrganizations,
        { sortDirection: sortDir, cursor: options.cursor, limit: options.limit },
        read(),
      );
      result = {
        items: actors
          .filter((actor) => !unlisted(actor))
          .map((actor) => toExploreAccount(actor, now)),
        cursor: cursor ?? null,
      };
    } else if (options.cursor) {
      result = await fetchOrgs(options.query, options.limit, options.cursor);
    } else {
      result = await searchMultiTerm({
        query: options.query,
        limit: options.limit,
        fetchTerm: (term, limit) => fetchOrgs(term, limit),
        keyOf: (a) => a.did,
        textOf: accountText,
      });
    }
    return {
      items: await withHandles(result.items),
      cursor: result.cursor,
    };
  }

  const fetchProfiles = async (
    query: string | undefined,
    limit: number,
    initialCursor?: string,
  ): Promise<{ items: ExploreAccount[]; cursor: string | null }> => {
    const items: ExploreAccount[] = [];
    let cursor: string | null = initialCursor ?? null;
    for (let step = 0; step < (options.type === "people" ? PEOPLE_READS : 1); step++) {
      const page = await profilePage({
        query,
        sort: options.sort,
        limit,
        cursor: cursor ?? undefined,
      });
      for (const profile of page.profiles) {
        const organization = page.organizations.get(profile.did);
        if (options.type === "people" && organization) continue;
        if (unlisted(organization)) continue;
        items.push(
          toExploreAccount(organization ?? { did: profile.did, profile, organization: null }, now),
        );
      }
      cursor = page.cursor;
      if (!cursor || items.length >= limit) break;
    }
    return { items, cursor };
  };

  const result =
    options.query && !options.cursor
      ? await searchMultiTerm({
          query: options.query,
          limit: options.limit,
          fetchTerm: (term, limit) => fetchProfiles(term, limit),
          keyOf: (a) => a.did,
          textOf: accountText,
        })
      : await fetchProfiles(options.query, options.limit, options.cursor);

  return { items: await withHandles(result.items), cursor: result.cursor };
}

export type FeaturedKind = "activities" | "projects" | "accounts";

/**
 * Featured: the projects in Ma Earth's Funding Round 3, as Ma Earth's own
 * account marked them (its "Ma Earth Round 3" badge, awarded to each project),
 * with their activities and the organizations behind them.
 */
const FEATURED_BADGE =
  "at://did:plc:7ffezlhobzihdt3nbazysgvr/app.certified.badge.definition/3mxttbmcbgc2e";
/** Pages of awards read, a hundred each: the round has about 200. */
const FEATURED_PAGES = 5;

/** The projects the featured badge was awarded to (not rejected), each once. */
async function featuredProjectUris(): Promise<string[]> {
  const { items: awards } = await readPages(
    async (cursor) => {
      const out = await api.call(
        app.certified.badge.listBadgeAwards,
        {
          badgeUris: [FEATURED_BADGE as AtUri],
          authors: [didOf(FEATURED_BADGE) as Did],
          responses: ["accepted", "unanswered"],
          limit: 100,
          cursor,
        },
        read(),
      );
      return { items: out.badgeAwards, cursor: out.cursor };
    },
    { pages: FEATURED_PAGES },
  );
  const uris = new Set<string>();
  for (const award of awards) {
    const subject = awardSubject(award.record.subject);
    if (subject && collectionOf(subject) === "org.hypercerts.collection") uris.add(subject);
  }
  return [...uris];
}

const byCreated = <T extends { uri: string; createdAt?: string }>(views: T[]) =>
  [...views]
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
    .map((view) => view.uri);

/**
 * Cached featured project collections, mapped to plain JSON inside `"use cache"`
 * so no raw `@atproto/lex` CID class instances cross the cache boundary.
 */
async function featuredProjects(): Promise<
  { uri: string; createdAt: string; activityUris: string[] }[]
> {
  "use cache";
  cacheLife("hours");
  cacheTag(tags.badge(FEATURED_BADGE));
  const projectUris = await featuredProjectUris();
  const collections = await fetchCollectionsByUris(projectUris);
  return collections.map((project) => ({
    uri: project.uri,
    createdAt: String(project.record.createdAt ?? ""),
    activityUris: (project.record.items ?? [])
      .map((item) => item.itemIdentifier.uri)
      .filter((uri) => collectionOf(uri) === "org.hypercerts.claim.activity"),
  }));
}

/**
 * The featured records of one kind, by URI (accounts by DID), each once and
 * newest first: projects and activities by their own createdAt, accounts by
 * their newest featured project.
 */
async function featuredUris(kind: FeaturedKind): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(tags.badge(FEATURED_BADGE));
  const projects = await featuredProjects();
  const newestProjects = byCreated(projects);
  if (kind === "projects") return newestProjects;
  if (kind === "accounts") return [...new Set(newestProjects.map(didOf))];
  const activityUris = [...new Set(projects.flatMap((project) => project.activityUris))];
  const activities = await fetchActivitiesByUris(activityUris);
  return byCreated(
    activities.map((a) => ({ uri: a.uri, createdAt: String(a.record.createdAt ?? "") })),
  );
}

/** A page of Featured, from `offset` (its cursor), newest or oldest first. */
export async function exploreFeatured<K extends FeaturedKind>(
  kind: K,
  offset: number,
  limit: number,
  sort: ExploreSort = "newest",
): Promise<Page<ExploreItem<K>>> {
  "use cache";
  publicData(tags.explore());
  const listed = await featuredUris(kind);
  const all = sort === "oldest" ? [...listed].reverse() : listed;
  const uris = all.slice(offset, offset + limit);
  const cursor = offset + limit < all.length ? String(offset + limit) : null;
  if (uris.length === 0) return { items: [] as ExploreItem<K>[], cursor: null };
  const now = Date.now();
  const inOrder = <T extends { uri: string }>(items: T[]) => {
    const byUri = new Map(items.map((item) => [item.uri, item]));
    return uris.flatMap((uri) => byUri.get(uri) ?? []);
  };

  if (kind === "accounts") {
    const cards = await getActorCards(uris);
    const items = cards.map((card) => ({ ...card, age: null }));
    return { items: items as ExploreItem<K>[], cursor };
  }
  if (kind === "projects") {
    const collections = await fetchCollectionsByUris(uris);
    const items = await withHandlesIn(
      inOrder(collections.map((collection) => toExploreProject(collection, now))),
      "author",
    );
    return { items: items as ExploreItem<K>[], cursor };
  }
  const activities = await fetchActivitiesByUris(uris);
  const items = await withHandlesIn(
    inOrder(activities.map((activity) => toExploreActivity(activity, now))),
    "author",
  );
  return { items: items as ExploreItem<K>[], cursor };
}

export type ExploreItem<K extends FeaturedKind> = K extends "activities"
  ? ExploreActivity
  : K extends "projects"
    ? ExploreProject
    : ExploreAccount;
