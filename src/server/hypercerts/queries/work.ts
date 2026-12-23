// Activities, projects, record counts, network counts, and workspace work queries.
import "server-only";

import type { l } from "@atproto/lex";
import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { nameOf } from "@/lib/format";
import { type RichText, richTextOf } from "@/lib/records/rich-text";
import { readPages } from "@/server/hypercerts/read-pages";
import { logError } from "@/server/telemetry/log";
import { tags } from "../cache";
import {
  type ActivityCard,
  type Contributor,
  collectionOf,
  didOf,
  ENDORSEMENT_BADGE_TYPE,
  isTrustedFundingReceipt,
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
  toReceipt,
  trustedFundingAuthors,
} from "../views";
import { getActorCards } from "./actors";
import {
  type ActivityView,
  type AtUri,
  api,
  chunks,
  type Did,
  fetchActivitiesByUris,
  fetchCollectionsByUris,
  LIST_TYPES,
  MAX_BATCH_URIS,
  missingData,
  placeOf,
  publicData,
  read,
  readOrNull,
  withHandles,
  withHandlesIn,
} from "./client";

async function fetchCollection(uri: string) {
  "use cache";
  cacheTag(tags.project(uri));

  const body = await readOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: uri as AtUri },
  });
  if (!body) {
    missingData();
    return null;
  }
  cacheLife("public");
  const view = body.collection;
  const hydrated = view.location?.record;
  // Map inside `"use cache"`: raw @atproto/lex views contain CID instances
  // whose prototypes are stripped on cache serialization, breaking blobCid().
  return {
    detail: toProjectDetail(view),
    location: hydrated ? { did: hydrated.did, record: plainLocation(hydrated.record) } : null,
  };
}

/**
 * The project as the API has it: its author's card without a handle (the
 * handle needs outside lookups). A project's page shows this first.
 */
export async function getProjectRecord(uri: string): Promise<ProjectDetail | null> {
  return (await fetchCollection(uri))?.detail ?? null;
}

/** The API resolves the current location by URI even after an edit. */
export async function getProjectPlace(uri: string): Promise<Place | null> {
  "use cache";
  cacheTag(tags.project(uri));
  const collection = await fetchCollection(uri);
  if (!collection) {
    missingData();
    return null;
  }
  cacheLife("public");
  const location = collection.location;
  if (!location) return null;
  return placeOf(location.record, location.did, { geocodeName: true });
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

/** A count of records; `capped` when there are more than were counted. */
export type Count = { value: number; capped: boolean };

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

/** Count of projects published by `dids` together, up to 100 of them (1 call). */
export async function getProjectCount(...dids: string[]): Promise<Count> {
  "use cache";
  for (const did of dids) publicData(tags.projects(did));

  const page = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: dids as Did[], types: ["project"], includeTotal: true, limit: 1 },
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
    getProjectCount(did),
    getListCount(did),
  ]);
  return { activities, projects, lists };
}

/** Public directory counts for the landing page. */
export type NetworkCounts = {
  accounts: number | null;
  organizations: number | null;
  projects: number | null;
  badges: number | null;
  endorsements: number | null;
};

type NetworkKind = keyof NetworkCounts;

/** Cache each total independently so an outage only hides the affected figures. */
async function countNetwork(kind: NetworkKind): Promise<number | null> {
  "use cache";
  try {
    const { totalCount } = await fetchNetworkCount(kind);
    if (totalCount === undefined) throw new Error("Missing network total");
    cacheLife("days");
    return totalCount;
  } catch (err) {
    unstable_rethrow(err);
    logError("[network counts] count failed", err, { kind });
    cacheLife("minutes");
    return null;
  }
}

function fetchNetworkCount(kind: NetworkKind) {
  const page = { limit: 1, includeTotal: true };
  switch (kind) {
    case "accounts":
      return api.call(
        app.certified.actor.searchActors,
        { ...page, search: "", excludeUnlisted: true },
        read(),
      );
    case "organizations":
      return api.call(
        app.certified.actor.listOrganizations,
        { ...page, excludeUnlisted: true },
        read(),
      );
    case "projects":
      return api.call(
        org.hypercerts.collection.listCollections,
        { ...page, types: ["project"] },
        read(),
      );
    case "badges":
    case "endorsements":
      return api.call(
        app.certified.badge.listBadgeAwards,
        {
          ...page,
          badgeTypes: kind === "endorsements" ? [ENDORSEMENT_BADGE_TYPE] : undefined,
          responses: ["accepted", "unanswered"],
        },
        read(),
      );
  }
}

/** The awards total includes endorsements. Show each award in just one figure. */
export async function getNetworkCounts(): Promise<NetworkCounts> {
  const [accounts, organizations, projects, awards, endorsements] = await Promise.all([
    countNetwork("accounts"),
    countNetwork("organizations"),
    countNetwork("projects"),
    countNetwork("badges"),
    countNetwork("endorsements"),
  ]);
  const badges =
    awards === null || endorsements === null ? null : Math.max(0, awards - endorsements);
  return { accounts, organizations, projects, badges, endorsements };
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

async function ownProjects(did: string): Promise<{ items: ProjectCard[]; more: boolean }> {
  "use cache";
  publicData(tags.projects(did));

  return readPages(
    async (cursor) => {
      const page = await api.call(
        org.hypercerts.collection.listCollections,
        { authors: [did as Did], types: ["project"], limit: 100, cursor },
        read(),
      );
      return { items: page.collections.map(toProjectCard), cursor: page.cursor };
    },
    { items: MAX_WORK },
  );
}

/** An account's own projects (newest first). */
export async function listOwnProjects(did: string): Promise<ProjectCard[]> {
  return (await ownProjects(did)).items;
}

// upstream: api-portfolio-network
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
        const items = await hydrateProjectCards(page.collections);
        return { items, cursor: page.cursor };
      },
      { items: MAX_WORK },
    ),
  ]);

  const own = new Set(activities.items.map((activity) => activity.uri));
  const allForeign = [...new Set(projects.items.flatMap((project) => project.activityUris))].filter(
    (uri) => !own.has(uri) && didOf(uri) !== did,
  );
  const foreignCap = Math.min(MAX_WORK, MAX_BATCH_URIS);
  const foreign = allForeign.slice(0, foreignCap);
  const others = (await fetchActivitiesByUris(foreign)).map(toActivityCard);

  return {
    projects: projects.items,
    activities: activities.items,
    others: await withHandlesIn(others, "author"),
    truncated: activities.more || projects.more || allForeign.length > foreignCap,
  };
}

function newestFirst(
  a: { createdAtIso: string | null; uri: string },
  b: { createdAtIso: string | null; uri: string },
): number {
  const ta = a.createdAtIso ? Date.parse(a.createdAtIso) : 0;
  const tb = b.createdAtIso ? Date.parse(b.createdAtIso) : 0;
  if (ta !== tb) return tb - ta;
  return rkeyOf(b.uri).localeCompare(rkeyOf(a.uri));
}

/** Who owns a project or activity in a combined personal + groups workspace view. */
export type WorkOwner = {
  did: string;
  name: string;
  isGroup: boolean;
};

/** How an account (or one of its groups) relates to a project on Workspace → Projects. */
export type ProjectRole = "created" | "funded";

/** One project in a workspace's Projects portfolio, with role and personal/group involvement. */
export type WorkspaceProjectEntry = {
  project: ProjectCard;
  /** Who created/owns the project (resolved for personal, groups, and third-party authors). */
  owner: WorkOwner | null;
  /** Activities belonging to this project (used to compute its timeframe). */
  activities: ActivityCard[];
  /** For each role, whether the personal account and/or a group has that role on this project. */
  involvement: Record<ProjectRole, { personal: boolean; group: boolean }>;
};

/** Only blob-backed coordinates still require another read. */
async function hydrateProjectCards(
  collections: Parameters<typeof toProjectCard>[0][],
): Promise<ProjectCard[]> {
  return Promise.all(
    collections.map(async (collection) => {
      const card = toProjectCard(collection);
      if (card.point) return card;
      const place = await inlinePlace(collection);
      return place ? { ...card, location: place.short ?? card.location, point: place.point } : card;
    }),
  );
}

/** The place of a location the API returned in full (stored as a blob, it is read). */
async function inlinePlace(collection: Parameters<typeof toProjectCard>[0]): Promise<Place | null> {
  const hydrated = collection.location?.record;
  if (!hydrated) return null;
  try {
    return await placeOf(plainLocation(hydrated.record), hydrated.did, { reverseGeocode: false });
  } catch (err) {
    unstable_rethrow(err);
    logError("[work] project location hydration failed", err, { uri: collection.uri });
    return null;
  }
}

async function cachedActivitiesByUris(sortedUris: string[]): Promise<ActivityCard[]> {
  "use cache";
  cacheLife("public");
  for (const did of new Set(sortedUris.map(didOf).filter((d): d is string => Boolean(d)))) {
    cacheTag(tags.activities(did));
  }
  return (await fetchActivitiesByUris(sortedUris)).map(toActivityCard);
}

async function fetchProjectsForItemUris(uris: string[]): Promise<ProjectCard[]> {
  if (uris.length === 0) return [];
  // 50, not 100: each batch reads one page of projects, and more items per
  // batch would match more projects than that page holds.
  const batches = chunks(uris, 50);
  const pages = await Promise.all(
    batches.map((batch) =>
      api.call(
        org.hypercerts.collection.listCollections,
        { itemUris: batch as AtUri[], types: ["project"], limit: 100 },
        read(),
      ),
    ),
  );
  const byUri = new Map<string, Parameters<typeof toProjectCard>[0]>();
  for (const page of pages) {
    for (const collection of page.collections) byUri.set(collection.uri, collection);
  }
  return hydrateProjectCards([...byUri.values()]);
}

async function getFundedProjects(
  did: string,
): Promise<{ projects: ProjectCard[]; truncated: boolean }> {
  "use cache";
  publicData(tags.projects(did));
  cacheTag(tags.funding(did));

  const trusted = trustedFundingAuthors(did);
  const receiptsPage = await readPages(
    async (cursor) => {
      const page = await api.call(
        org.hypercerts.funding.listReceipts,
        { from: [did], authors: trusted, limit: 100, cursor },
        read(),
      );
      return { items: page.receipts, cursor: page.cursor };
    },
    { items: MAX_WORK },
  );

  const receiptTargets = [
    ...new Set(
      receiptsPage.items
        .map(toReceipt)
        .filter((r) => isTrustedFundingReceipt(r, did))
        .map((r) => r.forUri)
        .filter((u): u is string => Boolean(u)),
    ),
  ];
  const fundedProjectUris = receiptTargets.filter(
    (uri) => collectionOf(uri) === "org.hypercerts.collection",
  );
  const fundedActivityUris = receiptTargets.filter(
    (uri) => collectionOf(uri) === "org.hypercerts.claim.activity",
  );

  const [fundedDirectViews, fundedViaActivities] = await Promise.all([
    fundedProjectUris.length > 0 ? fetchCollectionsByUris(fundedProjectUris) : Promise.resolve([]),
    fetchProjectsForItemUris(fundedActivityUris),
  ]);

  const fundedDirect = await hydrateProjectCards(
    fundedDirectViews.filter((view) => view.record.type === "project"),
  );
  const fundedMap = new Map<string, ProjectCard>();
  for (const p of fundedDirect) fundedMap.set(p.uri, p);
  for (const p of fundedViaActivities) fundedMap.set(p.uri, p);

  return {
    projects: [...fundedMap.values()],
    truncated: receiptsPage.more || fundedProjectUris.length > MAX_BATCH_URIS,
  };
}

/**
 * Full project portfolio for Workspace → Projects: projects created by `did`
 * (and any `groupDids` on a personal workspace), plus projects funded by those
 * accounts, with activity dates and owner info resolved.
 */
export async function getWorkspaceProjects(
  did: string,
  groupDids: string[],
): Promise<{
  entries: WorkspaceProjectEntry[];
  hasGroups: boolean;
  truncated: boolean;
}> {
  const uniqueGroups = [...new Set(groupDids.filter((groupDid) => groupDid !== did))];
  const allDids = [did, ...uniqueGroups];
  const hasGroups = uniqueGroups.length > 0;

  const [works, fundedList] = await Promise.all([
    Promise.all(allDids.map(getWork)),
    Promise.all(allDids.map(getFundedProjects)),
  ]);

  const emptyInvolvement = (): Record<ProjectRole, { personal: boolean; group: boolean }> => ({
    created: { personal: false, group: false },
    funded: { personal: false, group: false },
  });

  const projectByUri = new Map<string, ProjectCard>();
  const involvementByUri = new Map<
    string,
    Record<ProjectRole, { personal: boolean; group: boolean }>
  >();

  const record = (project: ProjectCard, role: ProjectRole, isPersonal: boolean) => {
    if (!projectByUri.has(project.uri)) projectByUri.set(project.uri, project);
    const inv = involvementByUri.get(project.uri) ?? emptyInvolvement();
    if (isPersonal) inv[role].personal = true;
    else inv[role].group = true;
    involvementByUri.set(project.uri, inv);
  };

  allDids.forEach((accountDid, index) => {
    const isPersonal = accountDid === did;
    const work = works[index];
    const funded = fundedList[index];
    for (const p of work.projects) record(p, "created", isPersonal);
    for (const p of funded.projects) record(p, "funded", isPersonal);
  });

  // Collect already-loaded activities and fetch any missing ones for related projects
  // so every project gets its true activity-derived period.
  const activityByUri = new Map<string, ActivityCard>();
  for (const work of works) {
    for (const a of work.activities) activityByUri.set(a.uri, a);
    for (const a of work.others) {
      if (!activityByUri.has(a.uri)) activityByUri.set(a.uri, a);
    }
  }
  const allMissingActivityUris = [
    ...new Set(
      [...projectByUri.values()]
        .flatMap((p) => p.activityUris)
        .filter((uri) => !activityByUri.has(uri)),
    ),
  ].sort();
  const missingCap = Math.min(MAX_WORK, MAX_BATCH_URIS);
  const missingActivityUris = allMissingActivityUris.slice(0, missingCap);
  // Resolve any uncached project activities and project owner display names in parallel.
  const authorDids = [
    ...new Set([...allDids, ...[...projectByUri.values()].map((p) => p.authorDid)]),
  ];
  const [extraActivities, actors] = await Promise.all([
    missingActivityUris.length > 0
      ? cachedActivitiesByUris(missingActivityUris).catch((err) => {
          unstable_rethrow(err);
          logError("[work] extra project activities lookup failed", err, {
            did,
            count: missingActivityUris.length,
          });
          return [] as ActivityCard[];
        })
      : Promise.resolve([] as ActivityCard[]),
    authorDids.length > 0
      ? getActorCards(authorDids).catch((err) => {
          unstable_rethrow(err);
          logError("[work] project owner cards lookup failed", err, {
            did,
            count: authorDids.length,
          });
          return [] as Awaited<ReturnType<typeof getActorCards>>;
        })
      : Promise.resolve([] as Awaited<ReturnType<typeof getActorCards>>),
  ]);
  for (const card of extraActivities) {
    activityByUri.set(card.uri, card);
  }
  const actorByDid = new Map(actors.map((a) => [a.did, a]));
  const groupSet = new Set(uniqueGroups);

  const ownerFor = (authorDid: string): WorkOwner | null => {
    const actor = actorByDid.get(authorDid);
    if (authorDid === did) {
      return hasGroups
        ? { did: authorDid, name: actor ? nameOf(actor) : "You", isGroup: false }
        : null;
    }
    if (groupSet.has(authorDid)) {
      return { did: authorDid, name: actor ? nameOf(actor) : authorDid, isGroup: true };
    }
    return {
      did: authorDid,
      name: actor ? nameOf(actor) : authorDid,
      isGroup: actor ? actor.isOrganization : true,
    };
  };

  const entries: WorkspaceProjectEntry[] = [...projectByUri.values()]
    .sort(newestFirst)
    .map((project) => ({
      project,
      owner: ownerFor(project.authorDid),
      activities: project.activityUris.flatMap((uri) => {
        const act = activityByUri.get(uri);
        return act ? [act] : [];
      }),
      involvement: involvementByUri.get(project.uri) ?? emptyInvolvement(),
    }));

  return {
    entries,
    hasGroups,
    truncated:
      works.some((w) => w.truncated) ||
      fundedList.some((f) => f.truncated) ||
      allMissingActivityUris.length > missingCap,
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
  cacheTag(tags.activities(didOf(uri)));

  const body = await readOrNull(org.hypercerts.claim.getActivity, {
    params: { uri: uri as AtUri },
  });
  if (!body) {
    missingData();
    return null;
  }
  cacheLife("public");
  const { activity } = body;
  return {
    ...toActivityCard(activity),
    shortDescription:
      typeof activity.record.shortDescription === "string"
        ? activity.record.shortDescription.trim() || null
        : null,
    description: richTextOf(activity.record.description),
    contributors: toContributors(activity.contributors),
  };
}

/** An activity's contributors with their verified handles, for links. */
export async function getActivityContributors(uri: string): Promise<Contributor[] | null> {
  "use cache";
  cacheTag(tags.activities(didOf(uri)));
  const activity = await getActivityRecord(uri);
  if (!activity) {
    missingData();
    return null;
  }
  cacheLife("public");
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
