// Curated list (`org.hypercerts.collection` list:*) read queries.
import "server-only";

import { app, org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { itemUrisOf } from "@/lib/records/lists";
import { isAtUri } from "@/lib/records/validate";
import { softFail } from "@/server/telemetry/soft-fail";
import { tags } from "../cache";
import {
  type ActivityCard,
  awardSubject,
  collectionOf,
  didOf,
  ENDORSEMENT_BADGE_TYPE,
  type EndorsementRef,
  formatDate,
  isAllowedBadgeIssuer,
  type ListCard,
  type ListItem,
  type Page,
  PLAIN_ENDORSEMENT,
  type ProjectCard,
  plainText,
  rkeyOf,
  toActivityCard,
  toActorCard,
  toBadgeCard,
  toEndorsementCard,
  toProjectCard,
} from "../views";
import { actorCards } from "./actors";
import {
  type AtUri,
  api,
  type BadgeAwardView,
  chunks,
  type Did,
  fetchActivitiesByUris,
  fetchCollectionsByUris,
  fetchOrNull,
  LIST_TYPES,
  PEOPLE_PAGE,
  requestOptions,
} from "./client";
import { getRecordTitles } from "./record-titles";
import { getIndexedEndorsement } from "./social";

const LIST_PAGE = 100;

const LIST_KIND = new Map<string, string>([
  ["list:accounts", "Accounts"],
  ["list:certs", "Activities"],
  ["list:projects", "Projects"],
  ["list:endorsements", "Endorsements"],
  ["list:badges", "Badges"],
]);

const asListTitle = (value: unknown) =>
  typeof value === "string" && value ? value : "Untitled list";

export async function getLists(did: string): Promise<{ lists: ListCard[]; more: boolean }> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.projects(did));

  const { collections, cursor } = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: [did as Did], types: LIST_TYPES, limit: LIST_PAGE },
    requestOptions(),
  );
  return {
    lists: collections.map((collection) => ({
      uri: collection.uri,
      rkey: rkeyOf(collection.uri),
      title: asListTitle(collection.record.title),
      kind:
        (typeof collection.record.type === "string"
          ? LIST_KIND.get(collection.record.type)
          : undefined) ?? "List",
      itemCount: Array.isArray(collection.record.items) ? collection.record.items.length : 0,
      // The short description, else the start of the long one (as staging shows).
      summary:
        (typeof collection.record.shortDescription === "string"
          ? collection.record.shortDescription
          : null) || plainText(collection.record.description),
    })),
    more: Boolean(cursor),
  };
}

type EndorsementListMembership = {
  uri: string;
  rkey: string;
  title: string;
  itemUris: string[];
};

/**
 * The account's own endorsement lists (`list:endorsements`) with their item
 * URIs, so Workspace → Endorsements → Given can show which lists include each
 * endorsement.
 */
export async function getEndorsementLists(did: string): Promise<EndorsementListMembership[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.projects(did));

  const { collections } = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: [did as Did], types: ["list:endorsements"], limit: LIST_PAGE },
    requestOptions(),
  );
  return collections.map((collection) => ({
    uri: collection.uri,
    rkey: rkeyOf(collection.uri),
    title: asListTitle(collection.record.title),
    itemUris: itemUrisOf(collection.record),
  }));
}

// One list, and its items a page at a time.

export type ListDetail = ListCard & {
  description: string | null;
  /** Its items' addresses, in the list's order. */
  itemUris: string[];
};

/** How many of a list's items a page resolves. */
const LIST_ITEMS_PAGE = 50;

/** The list `rkey` of `did`, or null when there is none (or it isn't a list). */
export async function getList(did: string, rkey: string): Promise<ListDetail | null> {
  "use cache";
  const uri = `at://${did}/org.hypercerts.collection/${rkey}`;
  cacheTag(tags.list(uri));

  const body = await fetchOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: uri as AtUri },
  });
  if (!body) {
    cacheLife("brief");
    return null;
  }
  cacheLife("public");
  const { record } = body.collection;
  if (!LIST_TYPES.includes(record.type ?? "")) return null;
  const itemUris = itemUrisOf(record);
  return {
    uri,
    rkey,
    title: asListTitle(record.title),
    kind: (typeof record.type === "string" ? LIST_KIND.get(record.type) : undefined) ?? "List",
    itemCount: itemUris.length,
    summary: typeof record.shortDescription === "string" ? record.shortDescription || null : null,
    description: plainText(record.description),
    itemUris,
  };
}

/**
 * The index's current CID and item URIs for collection `uri`, or null when
 * absent. Never cached: list actions wait on it before expiring cache tags.
 */
export async function getIndexedList(
  uri: string,
): Promise<{ cid: string; itemUris: string[] } | null> {
  const result = await api.xrpcSafe(org.hypercerts.collection.getCollection, {
    params: { uri: uri as AtUri },
    ...requestOptions(),
  });
  if (!result.success) return null;
  const { cid, record } = result.body.collection;
  return { cid, itemUris: itemUrisOf(record) };
}

/**
 * Uncached read of `did`'s lists of collection `type` (e.g. `list:accounts`),
 * with each list's item URIs, for the Add-to-list modal.
 */
export async function getIndexedListsByType(
  did: string,
  type: string,
): Promise<{ uri: string; rkey: string; title: string; itemCount: number; itemUris: string[] }[]> {
  const { collections } = await api.call(
    org.hypercerts.collection.listCollections,
    { authors: [did as Did], types: [type], limit: PEOPLE_PAGE },
    requestOptions(),
  );
  return collections.map((collection) => {
    const itemUris = itemUrisOf(collection.record);
    return {
      uri: collection.uri,
      rkey: rkeyOf(collection.uri),
      title: asListTitle(collection.record.title),
      itemCount: itemUris.length,
      itemUris,
    };
  });
}

/**
 * The index's plain endorsement by `actor` of each of `subjects` (DIDs, up to
 * 100), by subject, in one request; subjects past its one page are asked one
 * at a time ({@link getIndexedEndorsement}). Never cached: adding accounts to
 * an endorsement list asks it before endorsing.
 */
export async function getIndexedEndorsementsOf(
  actor: string,
  subjects: string[],
): Promise<Map<string, EndorsementRef>> {
  const endorsements = new Map<string, EndorsementRef>();
  if (subjects.length === 0) return endorsements;
  const page = await api.call(
    app.certified.badge.listBadgeAwards,
    { authors: [actor as Did], subjects, badgeTypes: [ENDORSEMENT_BADGE_TYPE], limit: 100 },
    requestOptions(),
  );
  for (const award of page.badgeAwards) {
    // The subjects filter also matches legacy awards whose subject is a bare DID.
    const raw: unknown = award.record.subject;
    const subject = typeof raw === "string" ? raw : awardSubject(raw);
    if (
      subject &&
      !endorsements.has(subject) &&
      toEndorsementCard(award).badge === PLAIN_ENDORSEMENT
    ) {
      endorsements.set(subject, { uri: award.uri, cid: award.cid });
    }
  }
  if (page.cursor) {
    await Promise.all(
      subjects
        .filter((subject) => !endorsements.has(subject))
        .map(async (subject) => {
          const endorsement = await getIndexedEndorsement(actor, subject);
          if (endorsement) endorsements.set(subject, endorsement);
        }),
    );
  }
  return endorsements;
}

// upstream: api-collection-item-kinds
/**
 * The list items `uris` name, in their order: up to a hundred records per call.
 */
export async function getItemsByUris(uris: string[], listUri?: string): Promise<ListItem[]> {
  "use cache";
  cacheLife("public");
  if (listUri) cacheTag(tags.list(listUri));

  const of = (...nsids: string[]) => uris.filter((uri) => nsids.includes(collectionOf(uri) ?? ""));
  const accountUris = of("app.certified.actor.profile", "app.bsky.actor.profile");
  const projectUris = of("org.hypercerts.collection");
  const activityUris = of("org.hypercerts.claim.activity");
  const awardUris = of("app.certified.badge.award");

  const entityTags = new Set<string>();
  for (const uri of accountUris) entityTags.add(tags.actor(didOf(uri)));
  for (const uri of projectUris) entityTags.add(tags.project(uri));
  for (const uri of activityUris) entityTags.add(tags.activities(didOf(uri)));
  for (const uri of awardUris) entityTags.add(tags.endorsements(didOf(uri)));
  for (const tag of entityTags) cacheTag(tag);

  const projects = new Map<string, ProjectCard>();
  const activities = new Map<string, ActivityCard>();
  const awards = new Map<string, BadgeAwardView>();
  const [collectionViews, activityViews] = await Promise.all([
    fetchCollectionsByUris(projectUris),
    fetchActivitiesByUris(activityUris),
    ...chunks([...new Set(awardUris.filter(isAtUri))]).map(async (batch) => {
      const { badgeAwards } = await api
        .call(
          app.certified.badge.listBadgeAwards,
          { uris: batch as AtUri[], limit: 100 },
          requestOptions(),
        )
        .catch(softFail({ badgeAwards: [] }, "[lists] badge award batch lookup failed"));
      for (const award of badgeAwards) awards.set(award.uri, award);
    }),
  ]);
  for (const view of collectionViews) projects.set(view.uri, toProjectCard(view));
  for (const view of activityViews) activities.set(view.uri, toActivityCard(view));

  // Every account and record the items name: listed accounts, project/activity
  // authors, and endorsement/badge issuers + recipients (resolved in one batch).
  const dids = new Set<string>([
    ...accountUris.map(didOf),
    ...[...projects.values()].map((project) => project.authorDid),
    ...[...activities.values()].map((activity) => activity.author.did),
    ...[...awards.values()].flatMap((award) => {
      const subject = awardSubject(award.record.subject);
      return subject?.startsWith("did:") ? [award.author.did, subject] : [award.author.did];
    }),
  ]);
  const awardRecordSubjects = [
    ...new Set(
      [...awards.values()].flatMap((award) => {
        const subject = awardSubject(award.record.subject);
        return subject?.startsWith("at://") ? [subject] : [];
      }),
    ),
  ];
  const [actors, subjectRecords] = await Promise.all([
    actorCards([...dids]),
    awardRecordSubjects.length > 0
      ? getRecordTitles(awardRecordSubjects)
      : Promise.resolve(new Map<string, { title: string; href: string }>()),
  ]);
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
      const subject = awardSubject(award.record.subject);
      const issuer = actors.get(award.author.did) ?? toActorCard(award.author);
      // toBadgeCard returns null for plain endorsements, so non-null means a badge award.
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
      return {
        kind: "endorsement",
        uri,
        issuer,
        subject: subject ? (actors.get(subject) ?? null) : null,
        date: formatDate(award.record.createdAt),
      };
    }
    const actor = accountUris.includes(uri) ? actors.get(didOf(uri)) : undefined;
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
