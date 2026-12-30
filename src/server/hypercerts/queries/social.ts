// Endorsements and follows (of accounts and of projects).
import "server-only";

import { app } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";
import { readPages } from "@/server/hypercerts/read-pages";
import { tags } from "../cache";
import {
  type ActorCard,
  ENDORSEMENT_BADGE_TYPE,
  type EndorsementRef,
  type FollowRef,
  getAwardSubject,
  isAllowedBadgeIssuer,
  isPlainEndorsement,
  type Page,
  type PersonRow,
  type ProjectCard,
  toActorCard,
  toEndorsementCard,
  toFollowRow,
  toProjectCard,
} from "../views";
import { getActorCardsByDid } from "./actors";
import { api, getRequestOptions, isCollectionView, PEOPLE_PAGE, withHandlesIn } from "./client";

// upstream: api-badge-award-filters
// A list needs just the first match per account. Revocation needs every copy.
// Neither may infer absence from an incomplete read before writing.
async function readPlainEndorsements(actor: Did, subjects: Did[], mode: "first" | "all") {
  const pending = new Set<string>(subjects);
  if (!pending.size) return [];
  return readPages(
    async (cursor) => {
      const page = await api.call(
        app.certified.badge.listBadgeAwards,
        {
          authors: [actor],
          subjects,
          badgeTypes: [ENDORSEMENT_BADGE_TYPE],
          limit: 100,
          cursor,
        },
        getRequestOptions(),
      );
      const items: [string, EndorsementRef][] = [];
      for (const award of page.badgeAwards) {
        const subject = getAwardSubject(award.record.subject);
        if (
          !subject ||
          !pending.has(subject) ||
          !isPlainEndorsement(award.badge?.record) ||
          !isAllowedBadgeIssuer(award.badge?.record, award.author.did)
        )
          continue;
        items.push([subject, { uri: award.uri, cid: award.cid }]);
        if (mode === "first") pending.delete(subject);
      }
      return { items, cursor: pending.size ? page.cursor : undefined };
    },
    { pages: 5, onLimit: "throw" },
  );
}

export async function getIndexedEndorsementsOf(actor: Did, subjects: Did[]) {
  return new Map(await readPlainEndorsements(actor, subjects, "first"));
}

export async function getIndexedEndorsements(actor: Did, subject: Did): Promise<EndorsementRef[]> {
  return (await readPlainEndorsements(actor, [subject], "all")).map(([, ref]) => ref);
}

/**
 * The index's plain endorsement of `subject` by `actor`, or null. Never
 * cached: the write action asks it whether the index has caught up.
 */
export async function getIndexedEndorsement(
  actor: Did,
  subject: Did,
): Promise<EndorsementRef | null> {
  return (await getIndexedEndorsementsOf(actor, [subject])).get(subject) ?? null;
}

/** {@link getIndexedEndorsement}, cached with the actor's endorsements. */
export async function getEndorsement(actor: Did, subject: Did): Promise<EndorsementRef | null> {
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
export async function getIndexedFollow(actor: Did, subject: Did): Promise<FollowRef | null> {
  const { follow } = await api.call(
    app.certified.graph.getFollow,
    { actor, subject },
    getRequestOptions(),
  );
  return follow ? { uri: follow.uri, cid: follow.cid } : null;
}

/** {@link getIndexedFollow}, cached with the actor's follows. */
export async function getFollow(actor: Did, subject: Did): Promise<FollowRef | null> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.follows(actor));
  return getIndexedFollow(actor, subject);
}

/**
 * The index's follow of record `entity` (a project) by `actor`, or null.
 * Never cached, like {@link getIndexedFollow}.
 */
export async function getIndexedEntityFollow(actor: Did, entity: AtUri): Promise<FollowRef | null> {
  const { follow } = await api.call(
    app.certified.graph.getEntityFollow,
    { actor, entity },
    getRequestOptions(),
  );
  return follow ? { uri: follow.uri, cid: follow.cid } : null;
}

/** {@link getIndexedEntityFollow}, cached with the actor's follows. */
export async function getEntityFollow(actor: Did, entity: AtUri): Promise<FollowRef | null> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.follows(actor));
  return getIndexedEntityFollow(actor, entity);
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
  did: Did,
  cursor?: string,
): Promise<Page<ProjectFollowRow>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.follows(did));

  const page = await api.call(
    app.certified.graph.listEntityFollowing,
    { actor: did, collectionTypes: ["project"], limit: FOLLOWS_PAGE, cursor },
    getRequestOptions(),
  );
  const rows = page.entities.flatMap((item) => toProjectFollowRow(item) ?? []);
  return {
    items: await withHandlesIn(rows, "author"),
    cursor: page.cursor ?? null,
  };
}

/** How many accounts follow a project, without fetching or resolving follower cards. */
export async function getProjectFollowerCount(uri: AtUri): Promise<number> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.project(uri));

  const { totalCount } = await api.call(
    app.certified.graph.listEntityFollowers,
    { entity: uri, limit: 1 },
    getRequestOptions(),
  );
  return totalCount;
}

/**
 * Who follows a project (an entity follow, app.certified.graph.entityFollow),
 * newest first (one page of FOLLOWS_PAGE), and how many do in all.
 */
export async function getProjectFollowers(
  uri: AtUri,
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
    { entity: uri, limit: FOLLOWS_PAGE, cursor },
    getRequestOptions(),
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
  did: Did,
  direction: "received" | "given",
  withHidden = false,
): Promise<PeoplePage> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.endorsements(did));
  const page = await getEndorsementPage(did, direction, withHidden);
  return direction === "given" ? page : { ...page, rows: await withHandlesIn(page.rows, "actor") };
}

/** The same, received endorsers without handles: for the header, which links none of them. */
async function getEndorsementPage(
  did: Did,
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
      : { authors: [did], badgeTypes: ["endorsement"], limit: PEOPLE_PAGE },
    getRequestOptions(),
  );
  const permitted = badgeAwards.filter((award) =>
    isAllowedBadgeIssuer(award.badge?.record, award.author.did),
  );
  const subjects =
    direction === "given"
      ? await getActorCardsByDid([
          ...new Set(
            permitted
              .map((award) => getAwardSubject(award.record.subject))
              .filter((subject) => subject !== null)
              .filter(isDid),
          ),
        ])
      : null;
  const rows: PersonRow[] = [];
  for (const award of permitted) {
    const card = toEndorsementCard(award);
    const subject = getAwardSubject(award.record.subject);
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
export async function getEndorsers(did: Did): Promise<{ endorsers: ActorCard[]; more: boolean }> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.endorsements(did));

  const { rows, more } = await getEndorsementPage(did, "received", false);
  const seen = new Set<string>();
  const endorsers = rows
    .map((row) => row.actor)
    .filter((actor) => !seen.has(actor.did) && seen.add(actor.did));
  return { endorsers, more };
}

/** Who follows `did` ("followers") or whom it follows ("following"), newest first, one page of FOLLOWS_PAGE. */
export async function getFollows(
  did: Did,
  direction: "followers" | "following",
  cursor?: string,
): Promise<Page<PersonRow>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.follows(did));

  const params = { actor: did, limit: FOLLOWS_PAGE, cursor };
  const { views, nextCursor } =
    direction === "followers"
      ? await api
          .call(app.certified.graph.listActorFollowers, params, getRequestOptions())
          .then((page) => ({ views: page.followers, nextCursor: page.cursor }))
      : await api
          .call(app.certified.graph.listActorFollowing, params, getRequestOptions())
          .then((page) => ({ views: page.following, nextCursor: page.cursor }));
  const rows = views.map((view) => ({
    ...toFollowRow(view),
    follow: { uri: view.follow.uri, cid: view.follow.cid },
  }));
  return { items: await withHandlesIn(rows, "actor"), cursor: nextCursor ?? null };
}
