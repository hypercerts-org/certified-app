// Endorsements and follows (of accounts and of projects).
import "server-only";

import { app } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { readPages } from "@/server/hypercerts/read-pages";
import { tags } from "../cache";
import {
  type ActorCard,
  awardSubject,
  ENDORSEMENT_BADGE_TYPE,
  type EndorsementCard,
  type EndorsementRef,
  type FollowRef,
  isAllowedBadgeIssuer,
  type Page,
  type PersonRow,
  PLAIN_ENDORSEMENT,
  type ProjectCard,
  toActorCard,
  toEndorsementCard,
  toFollowRow,
  toProjectCard,
} from "../views";
import { actorCards } from "./actors";
import {
  type AtUri,
  api,
  type Did,
  isCollectionView,
  PEOPLE_PAGE,
  requestOptions,
  withHandlesIn,
} from "./client";

type EndorsementSummary = {
  /** Received, leaving out those the account rejected. */
  receivedCount: number;
  /** Received and hidden by the account (rejected). */
  hiddenCount: number;
  given: number;
  latestReceived: EndorsementCard[];
};

/**
 * How many of the latest received endorsements every caller asks for: one
 * value, so the profile, its tabs and the workspace share one cached answer.
 */
const LATEST_ENDORSEMENTS = 3;

/**
 * Badge awards whose definition has badgeType "endorsement": counted as award
 * records (two awards to one account count as two).
 */
export async function getEndorsementSummary(did: string): Promise<EndorsementSummary> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.endorsements(did));

  const badgeTypes = ["endorsement"];
  const [received, hidden, given] = await Promise.all([
    api.call(
      app.certified.badge.listBadgeAwards,
      {
        subjects: [did],
        badgeTypes,
        responses: ["accepted", "unanswered"],
        includeTotal: true,
        limit: LATEST_ENDORSEMENTS,
      },
      requestOptions(),
    ),
    api.call(
      app.certified.badge.listBadgeAwards,
      { subjects: [did], badgeTypes, responses: ["rejected"], includeTotal: true, limit: 1 },
      requestOptions(),
    ),
    api.call(
      app.certified.badge.listBadgeAwards,
      { authors: [did as Did], badgeTypes, includeTotal: true, limit: 1 },
      requestOptions(),
    ),
  ]);
  const permitted = received.badgeAwards.filter((award) =>
    isAllowedBadgeIssuer(award.badge?.record, award.author.did),
  );
  return {
    receivedCount: received.totalCount ?? permitted.length,
    hiddenCount: hidden.totalCount ?? hidden.badgeAwards.length,
    given: given.totalCount ?? given.badgeAwards.length,
    latestReceived: await withHandlesIn(permitted.map(toEndorsementCard), "issuer"),
  };
}

/** How many endorsements `dids` received together, up to 100 of them, not counting hidden ones (1 call). */
export async function getReceivedEndorsementCount(...dids: string[]): Promise<number> {
  "use cache";
  cacheLife("public");
  for (const did of dids) cacheTag(tags.endorsements(did));

  const { badgeAwards, totalCount } = await api.call(
    app.certified.badge.listBadgeAwards,
    {
      subjects: dids,
      badgeTypes: ["endorsement"],
      responses: ["accepted", "unanswered"],
      includeTotal: true,
      limit: 1,
    },
    requestOptions(),
  );
  return totalCount ?? badgeAwards.length;
}

// upstream: api-badge-award-filters
/**
 * Every plain endorsement ("Endorsement" badge of type "endorsement") that
 * `actor` gave `subject` in the index. Never cached: the write action asks it
 * before creating or revoking, and waits on it after.
 */
export async function getIndexedEndorsements(
  actor: string,
  subject: string,
): Promise<EndorsementRef[]> {
  const { items: refs } = await readPages(
    async (cursor) => {
      const page = await api.call(
        app.certified.badge.listBadgeAwards,
        {
          authors: [actor as Did],
          subjects: [subject],
          badgeTypes: [ENDORSEMENT_BADGE_TYPE],
          limit: 100,
          cursor,
        },
        requestOptions(),
      );
      const items = page.badgeAwards.flatMap((award): EndorsementRef[] =>
        toEndorsementCard(award).badge === PLAIN_ENDORSEMENT
          ? [{ uri: award.uri, cid: award.cid }]
          : [],
      );
      return { items, cursor: page.cursor };
    },
    { pages: 5 },
  );
  return refs;
}

/**
 * The index's plain endorsement of `subject` by `actor`, or null. Never
 * cached: the write action asks it whether the index has caught up.
 */
export async function getIndexedEndorsement(
  actor: string,
  subject: string,
): Promise<EndorsementRef | null> {
  return (await getIndexedEndorsements(actor, subject))[0] ?? null;
}

/** {@link getIndexedEndorsement}, cached with the actor's endorsements. */
export async function getEndorsement(
  actor: string,
  subject: string,
): Promise<EndorsementRef | null> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.endorsements(actor));
  return getIndexedEndorsement(actor, subject);
}

/**
 * The index's follow of `subject` by `actor` (the earliest, if there are
 * duplicates), or null. Never cached: the write overlay asks it whether the
 * index has caught up with a follow or an unfollow.
 */
export async function getIndexedFollow(actor: string, subject: string): Promise<FollowRef | null> {
  const { follow } = await api.call(
    app.certified.graph.getFollow,
    { actor: actor as Did, subject: subject as Did },
    requestOptions(),
  );
  return follow ? { uri: follow.uri, cid: follow.cid } : null;
}

/** {@link getIndexedFollow}, cached with the actor's follows. */
export async function getFollow(actor: string, subject: string): Promise<FollowRef | null> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.follows(actor));
  return getIndexedFollow(actor, subject);
}

/**
 * The index's follow of record `entity` (a project) by `actor`, or null.
 * Never cached, like {@link getIndexedFollow}.
 */
export async function getIndexedEntityFollow(
  actor: string,
  entity: string,
): Promise<FollowRef | null> {
  const { follow } = await api.call(
    app.certified.graph.getEntityFollow,
    { actor: actor as Did, entity: entity as AtUri },
    requestOptions(),
  );
  return follow ? { uri: follow.uri, cid: follow.cid } : null;
}

/** {@link getIndexedEntityFollow}, cached with the actor's follows. */
export async function getEntityFollow(actor: string, entity: string): Promise<FollowRef | null> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.follows(actor));
  return getIndexedEntityFollow(actor, entity);
}

/**
 * How many follow `did`, and how many it follows: accounts and projects
 * together (`following`), and each kind on its own.
 */
type FollowCounts = {
  followers: number;
  following: number;
  followingAccounts: number;
  followingProjects: number;
};

export async function getFollowCounts(did: string): Promise<FollowCounts> {
  const [followers, following] = await Promise.all([
    getFollowerCount(did),
    getFollowingCounts(did),
  ]);
  return { followers, ...following };
}

/** How many accounts and projects `did` follows (getFollowCounts without its followers). */
export async function getFollowingCounts(did: string): Promise<Omit<FollowCounts, "followers">> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.follows(did));

  const [following, projects] = await Promise.all([
    api.call(
      app.certified.graph.listActorFollowing,
      { actor: did as Did, limit: 1 },
      requestOptions(),
    ),
    api.call(
      app.certified.graph.listEntityFollowing,
      { actor: did as Did, collectionTypes: ["project"], includeTotal: true, limit: 1 },
      requestOptions(),
    ),
  ]);
  const followingProjects = projects.totalCount ?? 0;
  return {
    following: following.totalCount + followingProjects,
    followingAccounts: following.totalCount,
    followingProjects,
  };
}

/** How many follow `dids` together, up to 100 of them (1 call). */
export async function getFollowerCount(...dids: string[]): Promise<number> {
  "use cache";
  cacheLife("public");
  for (const did of dids) cacheTag(tags.follows(did));

  const { counts } = await api.call(
    app.certified.graph.getFollowerCounts,
    { subjects: dids as Did[] },
    requestOptions(),
  );
  return counts.reduce((sum, { followerCount }) => sum + followerCount, 0);
}

/** A project an account follows, with the follow record that unfollowing deletes. */
export type ProjectFollowRow = { follow: FollowRef; project: ProjectCard; author: ActorCard };

/** Rows per page for paginated follow lists (accounts and followed projects). */
const FOLLOWS_PAGE = 30;

function toProjectFollowRow(
  item: app.certified.graph.listEntityFollowing.EntityFollowingItem,
): ProjectFollowRow | null {
  // Null when the followed project is gone (deleted, or not indexed): skip it.
  const view = item.entity;
  if (!isCollectionView(view)) return null;
  return {
    follow: { uri: item.follow.uri, cid: item.follow.cid },
    project: toProjectCard(view),
    author: toActorCard(view.author),
  };
}

/**
 * One page of the projects `did` follows (entity follows of org.hypercerts.collection),
 * newest first, with handles resolved for its authors.
 */
export async function getFollowedProjects(
  did: string,
  cursor?: string,
): Promise<Page<ProjectFollowRow>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.follows(did));

  const page = await api.call(
    app.certified.graph.listEntityFollowing,
    { actor: did as Did, collectionTypes: ["project"], limit: FOLLOWS_PAGE, cursor },
    requestOptions(),
  );
  const rows = page.entities.flatMap((item) => toProjectFollowRow(item) ?? []);
  return {
    items: await withHandlesIn(rows, "author"),
    cursor: page.cursor ?? null,
  };
}

/** How many accounts follow a project, without fetching or resolving follower cards. */
export async function getProjectFollowerCount(uri: string): Promise<number> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.project(uri));

  const { totalCount } = await api.call(
    app.certified.graph.listEntityFollowers,
    { entity: uri as AtUri, limit: 1 },
    requestOptions(),
  );
  return totalCount;
}

/**
 * Who follows a project (an entity follow, app.certified.graph.entityFollow),
 * newest first (one page of FOLLOWS_PAGE), and how many do in all.
 */
export async function getProjectFollowers(
  uri: string,
  cursor?: string,
): Promise<Page<PersonRow> & { total: number }> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.project(uri));

  const {
    followers,
    totalCount,
    cursor: nextCursor,
  } = await api.call(
    app.certified.graph.listEntityFollowers,
    { entity: uri as AtUri, limit: FOLLOWS_PAGE, cursor },
    requestOptions(),
  );
  return {
    items: await withHandlesIn(followers.map(toFollowRow), "actor"),
    cursor: nextCursor ?? null,
    total: totalCount,
  };
}

// Profile tabs: endorsements, followers and lists
//
// One page each (up to PEOPLE_PAGE rows); the pages say when there are more.

export type PeoplePage = { rows: PersonRow[]; more: boolean };

/**
 * Endorsements `did` received or gave, newest first. Received ones its
 * subject hid from its profile are left out, unless `withHidden` (the
 * workspace, where they can be shown again), which marks them `hidden`.
 */
export async function getEndorsements(
  did: string,
  direction: "received" | "given",
  withHidden = false,
): Promise<PeoplePage> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.endorsements(did));
  const page = await endorsementPage(did, direction, withHidden);
  return direction === "given" ? page : { ...page, rows: await withHandlesIn(page.rows, "actor") };
}

/** The same, received endorsers without handles: for the header, which links none of them. */
async function endorsementPage(
  did: string,
  direction: "received" | "given",
  withHidden: boolean,
): Promise<PeoplePage> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.endorsements(did));

  const { badgeAwards, cursor } = await api.call(
    app.certified.badge.listBadgeAwards,
    direction === "received"
      ? {
          subjects: [did],
          badgeTypes: ["endorsement"],
          responses: withHidden
            ? ["accepted", "unanswered", "rejected"]
            : ["accepted", "unanswered"],
          limit: PEOPLE_PAGE,
        }
      : { authors: [did as Did], badgeTypes: ["endorsement"], limit: PEOPLE_PAGE },
    requestOptions(),
  );
  const permitted = badgeAwards.filter((award) =>
    isAllowedBadgeIssuer(award.badge?.record, award.author.did),
  );
  const subjects =
    direction === "given"
      ? await actorCards([
          ...new Set(
            permitted
              .map((award) => awardSubject(award.record.subject))
              .filter((subject): subject is string => Boolean(subject?.startsWith("did:"))),
          ),
        ])
      : null;
  const rows: PersonRow[] = [];
  for (const award of permitted) {
    const card = toEndorsementCard(award);
    const subject = awardSubject(award.record.subject);
    const actor = subjects ? (subject ? subjects.get(subject) : undefined) : card.issuer;
    if (!actor) continue;
    rows.push({
      uri: award.uri,
      actor,
      badge: card.badge,
      note: card.note,
      dateLabel: card.createdLabel,
      hidden: award.responseStatus === "rejected",
    });
  }
  return { rows, more: Boolean(cursor) };
}

/**
 * The distinct accounts that endorsed `did`, most recent first, from its
 * latest endorsements: for the header's "Endorsed by" line.
 */
export async function getEndorsers(
  did: string,
): Promise<{ endorsers: ActorCard[]; more: boolean }> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.endorsements(did));

  const { rows, more } = await endorsementPage(did, "received", false);
  const seen = new Set<string>();
  const endorsers = rows
    .map((row) => row.actor)
    .filter((actor) => !seen.has(actor.did) && seen.add(actor.did));
  return { endorsers, more };
}

/** Who follows `did` ("followers") or whom it follows ("following"), newest first, one page of FOLLOWS_PAGE. */
export async function getFollows(
  did: string,
  direction: "followers" | "following",
  cursor?: string,
): Promise<Page<PersonRow>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.follows(did));

  const params = { actor: did as Did, limit: FOLLOWS_PAGE, cursor };
  const { views, nextCursor } =
    direction === "followers"
      ? await api
          .call(app.certified.graph.listActorFollowers, params, requestOptions())
          .then((page) => ({ views: page.followers, nextCursor: page.cursor }))
      : await api
          .call(app.certified.graph.listActorFollowing, params, requestOptions())
          .then((page) => ({ views: page.following, nextCursor: page.cursor }));
  const rows = views.map((view) => ({
    ...toFollowRow(view),
    follow: { uri: view.follow.uri, cid: view.follow.cid },
  }));
  return { items: await withHandlesIn(rows, "actor"), cursor: nextCursor ?? null };
}
