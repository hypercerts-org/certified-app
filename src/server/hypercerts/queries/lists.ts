// Curated list (`org.hypercerts.collection` list:*) read queries.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { getActivityHref, getProjectHref } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getItemUris } from "@/lib/records/lists";
import { isDid } from "@/lib/records/validate";
import { tags } from "../cache";
import {
  type ActorCard,
  formatDate,
  getAwardSubject,
  getCollectionFromUri,
  getDidFromUri,
  getPlainText,
  getRkeyFromUri,
  isAllowedBadgeIssuer,
  isPlainEndorsement,
  type ListCard,
  type ListItem,
  type Page,
  toActivityCard,
  toActorCard,
  toBadgeCard,
  toProjectCard,
} from "../views";
import { getActorCardsByDid } from "./actors";
import {
  api,
  fetchActivitiesByUris,
  fetchByUris,
  fetchCollectionsByUris,
  fetchOrNull,
  getRequestOptions,
  LIST_TYPES,
  PEOPLE_PAGE,
  withHandles,
} from "./client";
import { getRecordTitles } from "./record-titles";

const LIST_PAGE = 100;

const LIST_KIND = new Map<string, string>([
  ["list:accounts", "Accounts"],
  ["list:certs", "Activities"],
  ["list:projects", "Projects"],
  ["list:endorsements", "Endorsements"],
  ["list:badges", "Badges"],
]);

const toListTitle = (value: unknown) =>
  typeof value === "string" && value ? value : "Untitled list";

export async function getLists(did: Did): Promise<{ lists: ListCard[]; more: boolean }> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.projects(did));

  const { collections, cursor } = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: [did], types: LIST_TYPES, limit: LIST_PAGE },
    getRequestOptions(),
  );
  return {
    lists: collections.map((collection) => ({
      uri: collection.uri,
      rkey: getRkeyFromUri(collection.uri),
      title: toListTitle(collection.record.title),
      kind:
        (typeof collection.record.type === "string"
          ? LIST_KIND.get(collection.record.type)
          : undefined) ?? "List",
      itemCount: Array.isArray(collection.record.items) ? collection.record.items.length : 0,
      // The short description, else the start of the long one (as staging shows).
      summary:
        (typeof collection.record.shortDescription === "string"
          ? collection.record.shortDescription
          : null) || getPlainText(collection.record.description),
    })),
    more: Boolean(cursor),
  };
}

type EndorsementListMembership = {
  uri: AtUri;
  rkey: string;
  title: string;
  itemUris: AtUri[];
};

/**
 * The account's own endorsement lists (`list:endorsements`) with their item
 * URIs, so Workspace → Endorsements → Given can show which lists include each
 * endorsement.
 */
export async function getEndorsementLists(did: Did): Promise<EndorsementListMembership[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.projects(did));

  const { collections } = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: [did], types: ["list:endorsements"], limit: LIST_PAGE },
    getRequestOptions(),
  );
  return collections.map((collection) => ({
    uri: collection.uri,
    rkey: getRkeyFromUri(collection.uri),
    title: toListTitle(collection.record.title),
    itemUris: getItemUris(collection.record),
  }));
}

// One list, and its items a page at a time.

export type ListDetail = ListCard & {
  description: string | null;
  /** Its items' addresses, in the list's order. */
  itemUris: AtUri[];
};

/** How many of a list's items a page resolves. */
const LIST_ITEMS_PAGE = 50;

/** The list `rkey` of `did`, or null when there is none (or it isn't a list). */
export async function getList(did: Did, rkey: string): Promise<ListDetail | null> {
  "use cache";
  const uri: AtUri = `at://${did}/org.hypercerts.collection/${rkey}`;
  cacheTag(tags.list(uri));

  const body = await fetchOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: uri },
  });
  if (!body) {
    cacheLife("brief");
    return null;
  }
  cacheLife("public");
  const { record } = body.collection;
  if (!LIST_TYPES.includes(record.type ?? "")) return null;
  const itemUris = getItemUris(record);
  return {
    uri,
    rkey,
    title: toListTitle(record.title),
    kind: (typeof record.type === "string" ? LIST_KIND.get(record.type) : undefined) ?? "List",
    itemCount: itemUris.length,
    summary: typeof record.shortDescription === "string" ? record.shortDescription || null : null,
    description: getPlainText(record.description),
    itemUris,
  };
}

/**
 * The index's current CID and item URIs for collection `uri`, or null when
 * absent. Never cached: list actions wait on it before expiring cache tags.
 */
export async function getIndexedList(
  uri: AtUri,
): Promise<{ cid: string; itemUris: AtUri[] } | null> {
  const result = await api.xrpcSafe(org.hypercerts.collection.getCollection, {
    params: { uri: uri },
    ...getRequestOptions(),
  });
  if (!result.success) return null;
  const { cid, record } = result.body.collection;
  return { cid, itemUris: getItemUris(record) };
}

/**
 * Uncached read of `did`'s lists of collection `type` (e.g. `list:accounts`),
 * with each list's item URIs, for the Add-to-list modal.
 */
export async function getIndexedListsByType(
  did: Did,
  type: string,
): Promise<{ uri: AtUri; rkey: string; title: string; itemCount: number; itemUris: AtUri[] }[]> {
  const { collections } = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: [did], types: [type], limit: PEOPLE_PAGE },
    getRequestOptions(),
  );
  return collections.map((collection) => {
    const itemUris = getItemUris(collection.record);
    return {
      uri: collection.uri,
      rkey: getRkeyFromUri(collection.uri),
      title: toListTitle(collection.record.title),
      itemCount: itemUris.length,
      itemUris,
    };
  });
}

// upstream: api-collection-item-kinds
/**
 * The list items `uris` name, in their order: up to a hundred records per call.
 */
export async function getItemsByUris(uris: AtUri[], listUri?: AtUri): Promise<ListItem[]> {
  "use cache";
  cacheLife("public");
  if (listUri) cacheTag(tags.list(listUri));

  const of = (...nsids: string[]) =>
    uris.filter((uri) => nsids.includes(getCollectionFromUri(uri) ?? ""));
  const accountUris = of("app.certified.actor.profile", "app.bsky.actor.profile");
  const projectUris = of("org.hypercerts.collection");
  const activityUris = of("org.hypercerts.claim.activity");
  const awardUris = of("app.certified.badge.award");

  const entityTags = new Set<string>();
  for (const uri of accountUris) entityTags.add(tags.actor(getDidFromUri(uri)));
  for (const uri of projectUris) entityTags.add(tags.project(uri));
  for (const uri of activityUris) entityTags.add(tags.activities(getDidFromUri(uri)));
  for (const uri of awardUris) entityTags.add(tags.endorsements(getDidFromUri(uri)));
  for (const tag of entityTags) cacheTag(tag);

  const [collectionViews, activityViews, awardViews] = await Promise.all([
    fetchCollectionsByUris(projectUris),
    fetchActivitiesByUris(activityUris),
    fetchByUris(awardUris, async (batch) => {
      const { badgeAwards } = await api.call(
        app.certified.badge.listBadgeAwards,
        { uris: batch, limit: 100 },
        getRequestOptions(),
      );
      return badgeAwards;
    }),
  ]);
  const awards = new Map(awardViews.map((award) => [award.uri, award]));
  const embedded = new Map<Did, ActorCard>();
  const dids = new Set(accountUris.map(getDidFromUri));
  for (const { author } of [...collectionViews, ...activityViews, ...awardViews]) {
    if (author.profile || author.organization) embedded.set(author.did, toActorCard(author));
    else dids.add(author.did);
  }
  const projects = new Map(collectionViews.map((view) => [view.uri, toProjectCard(view)]));
  const activities = new Map(activityViews.map((view) => [view.uri, toActivityCard(view)]));

  const missingTitles = new Set<AtUri>();
  for (const award of awardViews) {
    const subject = getAwardSubject(award.record.subject);
    if (!subject) continue;
    if (isDid(subject)) dids.add(subject);
    else if (!projects.has(subject) && !activities.has(subject)) missingTitles.add(subject);
  }
  const [missingActors, subjectRecords] = await Promise.all([
    getActorCardsByDid(
      [...dids].filter((did) => !embedded.has(did)),
      false,
    ),
    getRecordTitles([...missingTitles]),
  ]);
  const named = await withHandles([...embedded.values(), ...missingActors.values()]);
  const actors = new Map<string, ActorCard>(named.map((actor) => [actor.did, actor]));
  projects.forEach((project) => {
    subjectRecords.set(project.uri, {
      title: project.title,
      href: getProjectHref(project),
      imageUrl: project.coverUrl,
    });
  });
  activities.forEach((activity) => {
    subjectRecords.set(activity.uri, {
      title: activity.title,
      href: getActivityHref(activity.uri),
      imageUrl: activity.imageUrl,
    });
  });
  const now = Date.now();

  return uris.map((uri): ListItem => {
    const project = projects.get(uri);
    if (project) {
      return { kind: "project", uri, project, author: actors.get(project.authorDid) ?? null };
    }
    const activity = activities.get(uri);
    if (activity) {
      const author = actors.get(activity.author.did);
      return {
        kind: "activity",
        uri,
        activity: author ? { ...activity, author } : activity,
      };
    }
    const award = awards.get(uri);
    if (award) {
      if (!isAllowedBadgeIssuer(award.badge?.record, award.author.did)) {
        return { kind: "missing", uri };
      }
      const subject = getAwardSubject(award.record.subject);
      const issuer = actors.get(award.author.did) ?? toActorCard(award.author);
      const card = toBadgeCard(award, now, { withRejected: true });
      if (card) {
        const subjectActor = subject?.startsWith("did:") ? actors.get(subject) : undefined;
        const subjectRecord = subject?.startsWith("at://")
          ? subjectRecords.get(subject)
          : undefined;
        return {
          kind: "badge",
          uri,
          badge: { ...card, issuer },
          recipient: subjectActor
            ? { kind: "account", actor: subjectActor }
            : subjectRecord
              ? { kind: "record", title: subjectRecord.title, href: subjectRecord.href }
              : null,
        };
      }
      if (!isPlainEndorsement(award.badge?.record)) return { kind: "missing", uri };
      return {
        kind: "endorsement",
        uri,
        issuer,
        subject: subject ? (actors.get(subject) ?? null) : null,
        dateLabel: formatDate(award.record.createdAt),
      };
    }
    const actor = accountUris.includes(uri) ? actors.get(getDidFromUri(uri)) : undefined;
    if (actor) return { kind: "account", uri, actor };
    return { kind: "missing", uri };
  });
}

/** A page of a list's items, from `offset`: for the list's page and "Load more". */
export async function getListItems(list: ListDetail, offset = 0): Promise<Page<ListItem>> {
  const uris = list.itemUris.slice(offset, offset + LIST_ITEMS_PAGE);
  const next = offset + LIST_ITEMS_PAGE;
  return {
    items: await getItemsByUris(uris, list.uri),
    cursor: next < list.itemUris.length ? String(next) : null,
  };
}

// Funding receipts
//
