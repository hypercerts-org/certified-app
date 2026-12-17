// Network Explore and Featured discovery queries.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { logError } from "@/lib/log";
import { readPages } from "@/lib/read-pages";
import { rank } from "@/lib/search";
import { isTestAccount } from "@/lib/test-accounts";
import { isDid, isHandle } from "@/lib/validate";
import { tags } from "../cache";
import { didOfSegment } from "./actors";
import {
  awardSubject,
  collectionOf,
  didOf,
  type ExploreAccount,
  type ExploreProject,
  type Page,
  toActorCard,
  toAge,
  toExploreProject,
} from "../views";
import { getActorCards } from "./actors";
import {
  type AtUri,
  api,
  type Did,
  fetchCollectionsByUris,
  publicData,
  read,
  withHandles,
  withHandlesIn,
} from "./client";

// Explore
//
// The network's projects and accounts, listed or searched; and Featured,
// the projects in Ma Earth's Funding Round 3. Test accounts and their
// projects are left out (lib/test-accounts).

export type ExploreSort = "newest" | "oldest";
export type AccountType = "all" | "people" | "organizations";

export const EXPLORE_PAGE = 24;

function pageParams(options: { sort: ExploreSort; cursor?: string; limit: number }) {
  return {
    sortDirection: options.sort === "oldest" ? "asc" : "desc",
    cursor: options.cursor,
    limit: options.limit,
  } as const;
}

type ExploreOptions = {
  query?: string;
  sort: ExploreSort;
  cursor?: string;
  limit: number;
  rankByRelevance?: boolean;
  /**
   * Keep test accounts in: for the account pickers (Add member, Award badge,
   * Endorse), which aren't a public listing, and which tests use.
   */
  withTestAccounts?: boolean;
};

// Share the cached page across previews and Explore. Only look up handles
// for the rows we show, after ranking and trimming the page.
export async function exploreProjects(
  options: ExploreOptions,
  previewRows?: number,
): Promise<Page<ExploreProject>> {
  const { items, cursor } = await projectPage(options);
  const rows = previewRows === undefined ? items : items.slice(0, previewRows);
  return { items: await withHandlesIn(rows, "author"), cursor };
}

/** How many pages Explore reads, at most, to fill one of its own when it leaves rows out. */
const FILL_READS = 4;

/**
 * Reads pages from `cursor` on, keeping the rows `keep` maps (null leaves
 * one out): while it left rows out and has fewer than `limit`, it reads on
 * for the rows still missing, up to FILL_READS reads. A page never holds
 * more than `limit` rows, and the cursor continues after the last row read.
 */
async function fillPage<T, R>(
  cursor: string | null,
  limit: number,
  read: (
    cursor: string | undefined,
    limit: number,
  ) => Promise<{ rows: T[]; cursor: string | null }>,
  keep: (row: T) => R | null,
): Promise<Page<R>> {
  const items: R[] = [];
  for (let step = 0; step < FILL_READS; step++) {
    const page = await read(cursor ?? undefined, limit - items.length);
    let skipped = false;
    for (const row of page.rows) {
      const item = keep(row);
      if (item) items.push(item);
      else skipped = true;
    }
    cursor = page.cursor;
    if (!cursor || !skipped || items.length >= limit) break;
  }
  return { items, cursor };
}

async function projectPage(options: ExploreOptions): Promise<Page<ExploreProject>> {
  "use cache";
  publicData(tags.explore());

  const now = Date.now();
  const { items, cursor } = await fillPage(
    options.cursor ?? null,
    options.limit,
    async (cursor, limit) => {
      const params = { ...pageParams({ ...options, cursor, limit }), types: ["project"] };
      const page = options.query
        ? await api.call(
            org.hypercerts.collection.searchCollections,
            { ...params, search: options.query },
            read(),
          )
        : await api.call(org.hypercerts.collection.listCollections, params, read());
      return { rows: page.collections, cursor: page.cursor ?? null };
    },
    (collection) => (isTestAccount(collection.did) ? null : toExploreProject(collection, now)),
  );
  const rows =
    options.rankByRelevance && options.query
      ? rank(options.query, items, (p) => ({ primary: p.title, secondary: p.summary ?? "" }))
      : items;
  return { items: rows, cursor };
}

type ActorView = org.hypercerts.api.defs.ActorView;
/**
 * Left out of Explore: organizations that asked not to be listed, and test
 * accounts unless `withTestAccounts`. Their pages stay reachable.
 */
const leftOut = (options: ExploreOptions, did: string, view?: ActorView | null) =>
  (!options.withTestAccounts && isTestAccount(did)) ||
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
async function profilePage(options: ExploreOptions) {
  const params = pageParams(options);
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

/**
 * Accounts: everyone (profiles, organizations among them), organizations
 * only, or people only. The API lists profiles and organizations but not
 * people, so People reads profiles and leaves the organizations out, reading
 * on (a few pages at most) until it has a page's worth.
 */
export async function exploreAccounts(
  options: ExploreOptions & { type: AccountType },
  previewRows?: number,
): Promise<Page<ExploreAccount>> {
  const { items, cursor } = await accountPage(options);
  const rows = previewRows === undefined ? items : items.slice(0, previewRows);
  return { items: await withHandles(rows), cursor };
}

async function accountPage(
  options: ExploreOptions & { type: AccountType },
): Promise<Page<ExploreAccount>> {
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
        if (exists && matchesType && !leftOut(options, view.did, view)) {
          return {
            items: [toExploreAccount(view, now)],
            cursor: null,
          };
        }
      }
    }
    if (isDid(cleanedQuery)) return { items: [], cursor: null };
  }

  const accountRows = (items: ExploreAccount[]) =>
    options.rankByRelevance && options.query
      ? rank(options.query, items, (a) => ({
          primary: a.displayName,
          secondary: a.description ?? "",
        }))
      : items;

  if (options.type === "organizations") {
    const { items, cursor } = await fillPage(
      options.cursor ?? null,
      options.limit,
      async (cursor, limit) => {
        const params = pageParams({ ...options, cursor, limit });
        const page = options.query
          ? await api.call(
              app.certified.actor.searchOrganizations,
              { ...params, search: options.query },
              read(),
            )
          : await api.call(app.certified.actor.listOrganizations, params, read());
        return { rows: page.actors, cursor: page.cursor ?? null };
      },
      (actor) => (leftOut(options, actor.did, actor) ? null : toExploreAccount(actor, now)),
    );
    return { items: accountRows(items), cursor };
  }

  // Profiles, people and organizations alike; People leaves the organizations out.
  const { items, cursor } = await fillPage(
    options.cursor ?? null,
    options.limit,
    async (cursor, limit) => {
      const page = await profilePage({ ...options, cursor, limit });
      return {
        rows: page.profiles.map((profile) => ({
          profile,
          organization: page.organizations.get(profile.did),
        })),
        cursor: page.cursor,
      };
    },
    ({ profile, organization }) => {
      if (options.type === "people" && organization) return null;
      if (leftOut(options, profile.did, organization)) return null;
      return toExploreAccount(
        organization ?? { did: profile.did, profile, organization: null },
        now,
      );
    },
  );
  return { items: accountRows(items), cursor };
}

export type FeaturedKind = "projects" | "accounts";

/**
 * Featured: the projects in Ma Earth's Funding Round 3, as Ma Earth's own
 * account marked them (its "Ma Earth Round 3" badge, awarded to each project),
 * and the organizations behind them.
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
    createdAt: typeof project.record.createdAt === "string" ? project.record.createdAt : "",
    activityUris: (Array.isArray(project.record.items) ? project.record.items : []).flatMap(
      (item) => {
        const ref =
          item && typeof item === "object"
            ? (item as { itemIdentifier?: unknown }).itemIdentifier
            : null;
        const uri = ref && typeof ref === "object" ? (ref as { uri?: unknown }).uri : undefined;
        return typeof uri === "string" && collectionOf(uri) === "org.hypercerts.claim.activity"
          ? [uri]
          : [];
      },
    ),
  }));
}

/**
 * The featured records of one kind, by URI (accounts by DID), each once and
 * newest first: projects by their own createdAt, accounts by their newest
 * featured project.
 */
async function featuredUris(kind: FeaturedKind): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(tags.badge(FEATURED_BADGE));
  const projects = await featuredProjects();
  const newestProjects = byCreated(projects);
  return kind === "projects" ? newestProjects : [...new Set(newestProjects.map(didOf))];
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
  const collections = await fetchCollectionsByUris(uris);
  const items = await withHandlesIn(
    inOrder(collections.map((collection) => toExploreProject(collection, now))),
    "author",
  );
  return { items: items as ExploreItem<K>[], cursor };
}

export type ExploreItem<K extends FeaturedKind> = K extends "projects"
  ? ExploreProject
  : ExploreAccount;
