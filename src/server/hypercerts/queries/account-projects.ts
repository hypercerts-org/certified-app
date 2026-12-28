// The projects an account and its organizations created or funded, with their
// activities: the Projects page of a profile and of a workspace.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { nameOf } from "@/lib/format";
import { readPages } from "@/server/hypercerts/read-pages";
import { logError } from "@/server/telemetry/log";
import { tags } from "../cache";
import {
  type ActivityCard,
  collectionOf,
  didOf,
  isTrustedFundingReceipt,
  type Place,
  type ProjectCard,
  plainLocation,
  rkeyOf,
  toActivityCard,
  toProjectCard,
  toReceipt,
  trustedFundingAuthors,
} from "../views";
import { getActorCards } from "./actors";
import {
  type AtUri,
  api,
  chunks,
  type Did,
  fetchActivitiesByUris,
  fetchCollectionsByUris,
  MAX_BATCH_URIS,
  placeOf,
  requestOptions,
  withHandlesIn,
} from "./client";

/** What a workspace's Projects and activities lists. */
type Work = {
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
  cacheLife("public");
  cacheTag(tags.activities(did));

  return readPages(
    async (cursor) => {
      const page = await api.call(
        org.hypercerts.claim.listActivities,
        { authors: [did as Did], limit: 100, cursor },
        requestOptions(),
      );
      return { items: page.activities.map(toActivityCard), cursor: page.cursor };
    },
    { items: MAX_WORK },
  );
}

// upstream: api-portfolio-network
/**
 * An account's projects and activities, for its workspace: every activity
 * it published, every project, and the activities other accounts published
 * that its projects hold.
 */
async function getWork(did: string): Promise<Work> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.activities(did));
  cacheTag(tags.projects(did));

  const [activities, projects] = await Promise.all([
    ownActivities(did),
    readPages(
      async (cursor) => {
        const page = await api.call(
          org.hypercerts.collection.listCollections,
          { authors: [did as Did], types: ["project"], limit: 100, cursor },
          requestOptions(),
        );
        const items = await withPlaces(page.collections);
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
export type ProjectOwner = {
  did: string;
  name: string;
  isGroup: boolean;
};

/** How an account (or one of its groups) relates to a project on Workspace → Projects. */
export type ProjectRole = "created" | "funded";

/** One project in a workspace's Projects portfolio, with role and personal/group involvement. */
export type AccountProject = {
  project: ProjectCard;
  /** Who created/owns the project (resolved for personal, groups, and third-party authors). */
  owner: ProjectOwner | null;
  /** Activities belonging to this project (used to compute its timeframe). */
  activities: ActivityCard[];
  /** For each role, whether the personal account and/or a group has that role on this project. */
  involvement: Record<ProjectRole, { personal: boolean; group: boolean }>;
};

/** Project cards with their places. Only coordinates stored as a blob take another read. */
async function withPlaces(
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
  const location = collection.location?.record;
  if (!location) return null;
  try {
    return await placeOf(plainLocation(location.record), location.did, { reverseGeocode: false });
  } catch (err) {
    unstable_rethrow(err);
    logError("[account projects] project location lookup failed", err, { uri: collection.uri });
    return null;
  }
}

async function fetchActivityCards(sortedUris: string[]): Promise<ActivityCard[]> {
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
        requestOptions(),
      ),
    ),
  );
  const byUri = new Map<string, Parameters<typeof toProjectCard>[0]>();
  for (const page of pages) {
    for (const collection of page.collections) byUri.set(collection.uri, collection);
  }
  return withPlaces([...byUri.values()]);
}

async function getFundedProjects(
  did: string,
): Promise<{ projects: ProjectCard[]; truncated: boolean }> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.projects(did));
  cacheTag(tags.funding(did));

  const trusted = trustedFundingAuthors(did);
  const receiptsPage = await readPages(
    async (cursor) => {
      const page = await api.call(
        org.hypercerts.funding.listReceipts,
        { from: [did], authors: trusted, limit: 100, cursor },
        requestOptions(),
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

  const fundedDirect = await withPlaces(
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
export async function getAccountProjects(
  did: string,
  groupDids: string[],
): Promise<{
  entries: AccountProject[];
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
      ? fetchActivityCards(missingActivityUris).catch((err) => {
          unstable_rethrow(err);
          logError("[account projects] extra project activities lookup failed", err, {
            did,
            count: missingActivityUris.length,
          });
          return [] as ActivityCard[];
        })
      : Promise.resolve([] as ActivityCard[]),
    authorDids.length > 0
      ? getActorCards(authorDids).catch((err) => {
          unstable_rethrow(err);
          logError("[account projects] project owner cards lookup failed", err, {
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

  const ownerFor = (authorDid: string): ProjectOwner | null => {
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

  const entries: AccountProject[] = [...projectByUri.values()].sort(newestFirst).map((project) => ({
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
