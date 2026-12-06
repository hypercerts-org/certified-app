// Activities, projects, record counts, network counts, and workspace work queries.
import "server-only";

import type { l } from "@atproto/lex";
import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { logError } from "@/lib/log";
import { readPages } from "@/lib/read-pages";
import { type RichText, richTextOf } from "@/lib/rich-text";
import { tags } from "../cache";
import {
  type ActivityCard,
  type Contributor,
  collectionOf,
  didOf,
  type Page,
  type Place,
  type ProjectCard,
  type ProjectDetail,
  plainLocation,
  rkeyOf,
  toActivityCard,
  toContributors,
  toProjectCard,
  toProjectDetail,
} from "../views";
import {
  type ActivityView,
  type AtUri,
  api,
  type Did,
  fetchActivitiesByUris,
  fetchCollectionsByUris,
  LIST_TYPES,
  placeOf,
  publicData,
  read,
  readOrNull,
  withHandles,
  withHandlesIn,
} from "./client";
import { getPlace } from "./locations";

export async function listActivitiesPage(options: {
  author: string;
  cursor?: string;
  limit: number;
}): Promise<Page<ActivityCard>> {
  "use cache";
  publicData(tags.activities(options.author));

  const { activities, cursor } = await api.call(
    org.hypercerts.claim.listActivities,
    { authors: [options.author as Did], cursor: options.cursor, limit: options.limit },
    read(),
  );
  return {
    items: await withHandlesIn(activities.map(toActivityCard), "author"),
    cursor: cursor ?? null,
  };
}

export async function listProjectsPage(options: {
  author: string;
  cursor?: string;
  limit?: number;
}): Promise<Page<ProjectCard>> {
  "use cache";
  publicData(tags.projects(options.author));

  const { collections, cursor } = await api.call(
    org.hypercerts.collection.listCollections,
    {
      authors: [options.author as Did],
      types: ["project"],
      cursor: options.cursor,
      limit: options.limit ?? 10,
    },
    read(),
  );
  return { items: collections.map(toProjectCard), cursor: cursor ?? null };
}

async function fetchCollection(uri: string) {
  "use cache";
  publicData(tags.project(uri));

  const body = await readOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: uri as AtUri },
  });
  if (!body) return null;
  const view = body.collection;
  const hydrated = view.location?.record;
  // Map inside `"use cache"`: raw @atproto/lex views contain CID instances
  // whose prototypes are stripped on cache serialization, breaking blobCid().
  return {
    detail: toProjectDetail(view),
    location: hydrated
      ? { kind: "record" as const, did: hydrated.did, record: plainLocation(hydrated.record) }
      : view.location?.uri
        ? { kind: "uri" as const, uri: view.location.uri }
        : null,
  };
}

/**
 * The project as the API has it: its author's card without a handle (the
 * handle needs outside lookups). A project's page shows this first.
 */
export async function getProjectRecord(uri: string): Promise<ProjectDetail | null> {
  "use cache";
  publicData(tags.project(uri));
  return (await fetchCollection(uri))?.detail ?? null;
}

/**
 * Where a project is, reusing `getCollection`'s hydrated location record
 * when available and falling back to `getPlace(uri)` only when the pinned
 * CID version wasn't hydrated.
 */
export async function getProjectPlace(uri: string): Promise<Place | null> {
  "use cache";
  publicData(tags.project(uri));
  const location = (await fetchCollection(uri))?.location;
  if (!location) return null;
  return location.kind === "record"
    ? placeOf(location.record, location.did)
    : getPlace(location.uri);
}

/**
 * Lightweight title + href + image resolution for project and activity URIs
 * without hydrating author cards or handles (used by feeds and badge lists).
 */
export async function resolveRecordTitles(
  uris: string[],
): Promise<Map<string, { title: string; href: string; imageUrl: string | null }>> {
  const out = new Map<string, { title: string; href: string; imageUrl: string | null }>();
  if (uris.length === 0) return out;
  const projectUris = uris.filter((uri) => collectionOf(uri) === "org.hypercerts.collection");
  const activityUris = uris.filter((uri) => collectionOf(uri) === "org.hypercerts.claim.activity");
  const [collections, activities] = await Promise.all([
    fetchCollectionsByUris(projectUris),
    fetchActivitiesByUris(activityUris),
  ]);
  for (const view of collections) {
    const project = toProjectCard(view);
    out.set(view.uri, {
      title: project.title,
      href: `/${project.authorDid}/project/${project.rkey}`,
      imageUrl: project.imageUrl,
    });
  }
  for (const view of activities) {
    const activity = toActivityCard(view);
    out.set(view.uri, {
      title: activity.title,
      href: `/${didOf(activity.uri)}/activity/${rkeyOf(activity.uri)}`,
      imageUrl: activity.imageUrl,
    });
  }
  return out;
}

export async function listProjectActivitiesPage(options: {
  project: string;
  cursor?: string;
}): Promise<Page<ActivityCard>> {
  "use cache";
  publicData(tags.project(options.project));

  const { items, cursor } = await api.call(
    org.hypercerts.collection.listCollectionItems,
    {
      collection: options.project as AtUri,
      cursor: options.cursor,
      limit: 10,
    },
    read(),
  );
  // Collection items can reference activities, nested collections or other
  // records; the spike shows activities only.
  const activities = items
    .map((item) => item.record)
    .filter(
      (record): record is l.$Typed<ActivityView> =>
        record?.$type === "org.hypercerts.claim.getActivity#activityView",
    );
  return {
    items: await withHandlesIn(activities.map(toActivityCard), "author"),
    cursor: cursor ?? null,
  };
}

// The overview's counts and latest rows, all public, indexed data. Activities,
// collections, badge awards, and follows support `includeTotal: true`; profiles
// and organizations still don't, so their network counts page through up to
// MAX_COUNTED and say "1,000+" beyond it.

const MAX_COUNTED = 1_000;

/** A count of records; `capped` when there are more than were counted. */
export type Count = { value: number; capped: boolean };

async function countPages<T>(
  load: (cursor: string | undefined) => Promise<{ items: T[]; cursor?: string }>,
): Promise<Count> {
  const { items, more } = await readPages(load, { items: MAX_COUNTED });
  return { value: items.length, capped: more };
}

/** A count the API totals (`includeTotal`), or the page's own length when it gives none. */
function totalOf(totalCount: number | undefined, page: unknown[]): Count {
  return { value: totalCount ?? page.length, capped: false };
}

export type RecordCounts = { activities: Count; projects: Count; lists: Count };

/** Count of curated lists published by `did` (1 call, for the profile rail). */
export async function getListCount(did: string): Promise<Count> {
  "use cache";
  publicData(tags.projects(did));

  const page = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: [did as Did], types: LIST_TYPES, includeTotal: true, limit: 1 },
    read(),
  );
  return totalOf(page.totalCount, page.collections);
}

export async function getRecordCounts(did: string): Promise<RecordCounts> {
  "use cache";
  publicData(tags.activities(did));
  cacheTag(tags.projects(did));

  const [activities, projects, lists] = await Promise.all([
    api
      .call(
        org.hypercerts.claim.listActivities,
        { authors: [did as Did], includeTotal: true, limit: 1 },
        read(),
      )
      .then((page) => totalOf(page.totalCount, page.activities)),
    api
      .call(
        org.hypercerts.collection.listCollections,
        { authors: [did as Did], types: ["project"], includeTotal: true, limit: 1 },
        read(),
      )
      .then((page) => totalOf(page.totalCount, page.collections)),
    getListCount(did),
  ]);
  return { activities, projects, lists };
}

/** The network's size, for the landing page: exact counts cached for hours. */
export type NetworkCounts = {
  people: Count | null;
  organizations: Count | null;
  projects: Count | null;
  activities: Count | null;
  badges: Count | null;
  endorsements: Count | null;
};

type NetworkKind = keyof NetworkCounts;

/**
 * One kind's size across the network: cached for hours, or null cached for
 * minutes when it can't be had (one bad record fails a whole page's
 * validation), so a failure is asked again soon and never fails the page.
 * Projects, activities, and endorsements use `includeTotal: true`; profiles
 * and organizations still page through, capped at MAX_COUNTED.
 */
async function countNetwork(kind: NetworkKind): Promise<Count | null> {
  "use cache: remote";
  try {
    const count = await fetchNetworkCount(kind);
    cacheLife("days");
    return count;
  } catch (err) {
    logError("[network counts] count failed", err, { kind });
    cacheLife("minutes");
    return null;
  }
}

async function fetchNetworkCount(kind: NetworkKind): Promise<Count> {
  const page = { limit: 100 };
  switch (kind) {
    case "people":
      return countPages(async (cursor) => {
        const r = await api.call(app.certified.actor.listProfiles, { ...page, cursor }, read());
        return { items: r.profiles, cursor: r.cursor };
      });
    case "organizations":
      return countPages(async (cursor) => {
        const r = await api.call(
          app.certified.actor.listOrganizations,
          { ...page, cursor },
          read(),
        );
        return { items: r.actors, cursor: r.cursor };
      });
    case "projects": {
      const r = await api.call(
        org.hypercerts.collection.listCollections,
        { types: ["project"], includeTotal: true, limit: 1 },
        read(),
      );
      return totalOf(r.totalCount, r.collections);
    }
    case "activities": {
      const r = await api.call(
        org.hypercerts.claim.listActivities,
        { includeTotal: true, limit: 1 },
        read(),
      );
      return totalOf(r.totalCount, r.activities);
    }
    case "badges": {
      const [all, end] = await Promise.all([
        api.call(
          app.certified.badge.listBadgeAwards,
          { responses: ["accepted", "unanswered"], includeTotal: true, limit: 1 },
          read(),
        ),
        api.call(
          app.certified.badge.listBadgeAwards,
          {
            badgeTypes: ["endorsement"],
            responses: ["accepted", "unanswered"],
            includeTotal: true,
            limit: 1,
          },
          read(),
        ),
      ]);
      const total = all.totalCount ?? all.badgeAwards.length;
      const endorsements = end.totalCount ?? end.badgeAwards.length;
      return { value: Math.max(0, total - endorsements), capped: false };
    }
    case "endorsements": {
      const r = await api.call(
        app.certified.badge.listBadgeAwards,
        {
          badgeTypes: ["endorsement"],
          responses: ["accepted", "unanswered"],
          includeTotal: true,
          limit: 1,
        },
        read(),
      );
      return totalOf(r.totalCount, r.badgeAwards);
    }
  }
}

const NETWORK_KINDS: NetworkKind[] = [
  "people",
  "organizations",
  "projects",
  "activities",
  "badges",
  "endorsements",
];

/** The network's size for the landing page, each kind cached on its own. */
export async function getNetworkCounts(): Promise<NetworkCounts> {
  const counts = await Promise.all(NETWORK_KINDS.map(countNetwork));
  return Object.fromEntries(NETWORK_KINDS.map((kind, i) => [kind, counts[i]])) as NetworkCounts;
}

/** What a workspace's Projects and activities lists. */
export type Work = {
  projects: ProjectCard[];
  /** The account's own activities, newest first. */
  activities: ActivityCard[];
  /** Other accounts' activities that sit in its projects. */
  others: ActivityCard[];
  /** Whether there were more activities or projects than were loaded. */
  truncated: boolean;
};

const MAX_WORK = 500;

async function ownActivities(did: string): Promise<{ items: ActivityCard[]; more: boolean }> {
  "use cache";
  publicData(tags.activities(did));

  return readPages(
    async (cursor) => {
      const page = await api.call(
        org.hypercerts.claim.listActivities,
        { authors: [did as Did], limit: 100, cursor },
        read(),
      );
      return { items: page.activities.map(toActivityCard), cursor: page.cursor };
    },
    { items: MAX_WORK },
  );
}

/** An account's own activities (newest first), without projects or foreign activities. */
export async function listOwnActivities(did: string): Promise<ActivityCard[]> {
  return (await ownActivities(did)).items;
}

/**
 * An account's projects and activities, for its workspace: every activity
 * it published, every project, and the activities other accounts published
 * that its projects hold.
 */
export async function getWork(did: string): Promise<Work> {
  "use cache";
  publicData(tags.activities(did));
  cacheTag(tags.projects(did));

  const [activities, projects] = await Promise.all([
    ownActivities(did),
    readPages(
      async (cursor) => {
        const page = await api.call(
          org.hypercerts.collection.listCollections,
          { authors: [did as Did], types: ["project"], limit: 100, cursor },
          read(),
        );
        return { items: page.collections.map(toProjectCard), cursor: page.cursor };
      },
      { items: MAX_WORK },
    ),
  ]);

  const own = new Set(activities.items.map((activity) => activity.uri));
  const foreign = [...new Set(projects.items.flatMap((project) => project.activityUris))].filter(
    (uri) => !own.has(uri) && didOf(uri) !== did,
  );
  const others = (await fetchActivitiesByUris(foreign)).map(toActivityCard);

  return {
    projects: projects.items,
    activities: activities.items,
    others: await withHandlesIn(others, "author"),
    truncated: activities.more || projects.more,
  };
}

/** Whether the index shows project (collection) `uri` yet. Never cached: actions ask it after a write. */
export async function projectIndexed(uri: string): Promise<boolean> {
  return (await getIndexedProjectCid(uri)) !== null;
}

/** Uncached: the indexed CID of project (collection) `uri`, or null when absent. */
export async function getIndexedProjectCid(uri: string): Promise<string | null> {
  const body = await readOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: uri as AtUri },
  });
  return body?.collection.cid ?? null;
}

/** Whether the index shows activity `uri` yet. Never cached: actions ask it after a write. */
export async function activityIndexed(uri: string): Promise<boolean> {
  return (await getIndexedActivityCid(uri)) !== null;
}

/** Uncached: the indexed CID of activity `uri`, or null when absent. */
export async function getIndexedActivityCid(uri: string): Promise<string | null> {
  const body = await readOrNull(org.hypercerts.claim.getActivity, {
    params: { uri: uri as AtUri },
  });
  return body?.activity.cid ?? null;
}

/** An activity as its own page shows it: the card, its full text (rich-text) and who did it. */
export type ActivityDetail = ActivityCard & {
  /** Its own short description only (a card's summary falls back to the long text). */
  shortDescription: string | null;
  description: RichText | null;
  contributors: Contributor[];
};

/**
 * The activity as the API has it: its author's and contributors' cards
 * without handles (handles need outside lookups, one account each). An
 * activity's page shows this first.
 */
export async function getActivityRecord(uri: string): Promise<ActivityDetail | null> {
  "use cache";
  publicData(tags.activities(didOf(uri)));

  const body = await readOrNull(org.hypercerts.claim.getActivity, {
    params: { uri: uri as AtUri },
  });
  if (!body) return null;
  const { activity } = body;
  return {
    ...toActivityCard(activity),
    shortDescription: activity.record.shortDescription?.trim() || null,
    description: richTextOf(activity.record.description),
    contributors: toContributors(activity.contributors),
  };
}

/** An activity's contributors with their verified handles, for links. */
export async function getActivityContributors(uri: string): Promise<Contributor[] | null> {
  "use cache";
  publicData(tags.activities(didOf(uri)));
  const activity = await getActivityRecord(uri);
  if (!activity) return null;
  const { contributors } = activity;
  const actors = await withHandles(contributors.flatMap((c) => (c.actor ? [c.actor] : [])));
  let next = 0;
  return contributors.map((c) => (c.actor ? { ...c, actor: actors[next++] } : c));
}

// What others add to an activity or a project

/** The projects holding activity `uri`, any author's. */
export async function getProjectsWith(uri: string): Promise<ProjectCard[]> {
  "use cache";
  publicData(tags.context(uri));
  cacheTag(tags.activities(didOf(uri)));

  const { collections } = await api.call(
    org.hypercerts.collection.listCollections,
    { itemUris: [uri as AtUri], types: ["project"], limit: 20 },
    read(),
  );
  return collections.map(toProjectCard);
}
