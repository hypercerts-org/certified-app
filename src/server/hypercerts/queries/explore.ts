// Network Explore and Featured discovery queries.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { getItemUris } from "@/lib/records/lists";
import { isDid, isHandle } from "@/lib/records/validate";
import { readPages } from "@/server/hypercerts/read-pages";
import { isTestAccount } from "@/server/hypercerts/test-accounts";
import { tags } from "../cache";
import {
  type ExploreAccount,
  type ExploreProject,
  getAwardSubject,
  getCollectionFromUri,
  getDidFromUri,
  isUnlisted,
  type Page,
  toActorCard,
  toAge,
  toExploreProject,
} from "../views";
import { fetchActor, getActorCards } from "./actors";
import {
  type AtUri,
  api,
  type Did,
  fetchCollectionsByUris,
  getRequestOptions,
  withHandles,
  withHandlesIn,
} from "./client";

// Explore
//
// The network's projects and accounts, listed or searched; and Featured,
// the projects in Ma Earth's Funding Round 3. Test accounts and their
// projects are left out (server/hypercerts/test-accounts).

export type ExploreSort = "newest" | "oldest";
export type AccountType = "all" | "people" | "organizations";

export const EXPLORE_PAGE = 24;

function toPageParams(options: { sort: ExploreSort; cursor?: string; limit: number }) {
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
  /**
   * Keep test accounts in: for the account pickers (Add member, Award badge,
   * Endorse), which aren't a public listing, and which tests use.
   */
  withTestAccounts?: boolean;
};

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

export async function getExploreProjects(options: ExploreOptions): Promise<Page<ExploreProject>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.explore());

  const now = Date.now();
  const { items, cursor } = await fillPage(
    options.cursor ?? null,
    options.limit,
    async (cursor, limit) => {
      const params = { ...toPageParams({ ...options, cursor, limit }), types: ["project"] };
      const page = options.query
        ? await api.call(
            org.hypercerts.collection.searchCollections,
            {
              ...params,
              search: options.query,
              sortBy: options.sort === "oldest" ? "createdAt" : "relevance",
            },
            getRequestOptions(),
          )
        : await api.call(org.hypercerts.collection.listCollections, params, getRequestOptions());
      return { rows: page.collections, cursor: page.cursor ?? null };
    },
    (collection) =>
      isTestAccount(collection.did) || isUnlisted(collection.author)
        ? null
        : toExploreProject(collection, now),
  );
  return { items: await withHandlesIn(items, "author"), cursor };
}

type ActorView = org.hypercerts.api.defs.ActorView;

/** An account, dated by its profile (or, without one, its organization record). */
function toExploreAccount(view: ActorView, now: number): ExploreAccount {
  const created = view.profile?.record.createdAt ?? view.organization?.record.createdAt;
  return { ...toActorCard(view), age: toAge(created, now) };
}

export async function getExploreAccounts(
  options: ExploreOptions & { type: AccountType },
): Promise<Page<ExploreAccount>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.explore());
  const now = Date.now();

  const cleanedQuery = options.query?.trim().replace(/^@/, "");
  const hasOrganizationRecord =
    options.type === "all" ? undefined : options.type === "organizations";
  const visible = (did: string) => options.withTestAccounts || !isTestAccount(did);
  if (cleanedQuery && (isDid(cleanedQuery) || isHandle(cleanedQuery)) && !options.cursor) {
    const actor = await fetchActor(cleanedQuery);
    if (actor) {
      const {
        did,
        handle,
        displayName,
        description,
        avatarUrl,
        isOrganization,
        hasProfile,
        unlisted,
      } = actor.detail;
      if (
        (hasProfile || isOrganization) &&
        !unlisted &&
        visible(did) &&
        (hasOrganizationRecord === undefined || isOrganization === hasOrganizationRecord)
      ) {
        return {
          items: [
            {
              did,
              handle,
              displayName,
              description,
              avatarUrl,
              isOrganization,
              age: toAge(actor.createdAt, now),
            },
          ],
          cursor: null,
        };
      }
    }
    if (isDid(cleanedQuery)) return { items: [], cursor: null };
  }

  // Blank search lists the whole directory, including organizations without
  // profiles. Only the app's own test-account filter still needs page refill.
  const { items, cursor } = await fillPage(
    options.cursor ?? null,
    options.limit,
    async (cursor, limit) => {
      const page = await api.call(
        app.certified.actor.searchActors,
        {
          ...toPageParams({ ...options, cursor, limit }),
          search: options.query ?? "",
          sortBy: options.query && options.sort !== "oldest" ? "relevance" : "createdAt",
          excludeUnlisted: true,
          hasOrganizationRecord,
        },
        getRequestOptions(),
      );
      return { rows: page.actors, cursor: page.cursor ?? null };
    },
    (actor) => (visible(actor.did) ? toExploreAccount(actor, now) : null),
  );
  return { items: await withHandles(items), cursor };
}

export type FeaturedKind = "projects" | "accounts";

// upstream: api-quality-filtering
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
async function getFeaturedProjectUris(): Promise<string[]> {
  const awards = await readPages(
    async (cursor) => {
      const page = await api.call(
        app.certified.badge.listBadgeAwards,
        {
          badgeUris: [FEATURED_BADGE as AtUri],
          authors: [getDidFromUri(FEATURED_BADGE) as Did],
          responses: ["accepted", "unanswered"],
          limit: 100,
          cursor,
        },
        getRequestOptions(),
      );
      return { items: page.badgeAwards, cursor: page.cursor };
    },
    { pages: FEATURED_PAGES, onLimit: "throw" },
  );
  const uris = new Set<string>();
  for (const award of awards) {
    const subject = getAwardSubject(award.record.subject);
    if (subject && getCollectionFromUri(subject) === "org.hypercerts.collection") uris.add(subject);
  }
  return [...uris];
}

const sortUrisByCreated = <T extends { uri: string; createdAt?: string }>(views: T[]) =>
  [...views]
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
    .map((view) => view.uri);

/**
 * Cached featured project collections, mapped to plain JSON inside `"use cache"`
 * so no raw `@atproto/lex` CID class instances cross the cache boundary.
 * An unlisted organization's are left out.
 */
async function getFeaturedProjects(): Promise<
  { uri: string; createdAt: string; activityUris: string[] }[]
> {
  "use cache";
  cacheLife("hours");
  cacheTag(tags.badge(FEATURED_BADGE), tags.featured());
  const projectUris = await getFeaturedProjectUris();
  const collections = await fetchCollectionsByUris(projectUris);
  const listed = collections.filter((project) => !isUnlisted(project.author));
  return listed.map((project) => ({
    uri: project.uri,
    createdAt: typeof project.record.createdAt === "string" ? project.record.createdAt : "",
    activityUris: getItemUris(project.record).filter(
      (uri) => getCollectionFromUri(uri) === "org.hypercerts.claim.activity",
    ),
  }));
}

/**
 * The featured records of one kind, by URI (accounts by DID), each once and
 * newest first: projects by their own createdAt, accounts by their newest
 * featured project.
 */
async function getFeaturedUris(kind: FeaturedKind): Promise<string[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(tags.badge(FEATURED_BADGE), tags.featured());
  const projects = await getFeaturedProjects();
  const newestProjects = sortUrisByCreated(projects);
  return kind === "projects" ? newestProjects : [...new Set(newestProjects.map(getDidFromUri))];
}

/** A page of Featured, from `offset` (its cursor), newest or oldest first. */
export async function getExploreFeatured<K extends FeaturedKind>(
  kind: K,
  offset: number,
  limit: number,
  sort: ExploreSort = "newest",
): Promise<Page<ExploreItem<K>>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.explore());
  const listed = await getFeaturedUris(kind);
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
