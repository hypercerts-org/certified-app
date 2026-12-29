// Likes and reposts: how many a record has, the visitor's own, and who made them.
import "server-only";

import { app } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import type { ReactionKind, Reactions } from "@/lib/records/reactions";
import { tags } from "../cache";
import { type ActorCard, type Page, toActorCard } from "../views";
import {
  type AtUri,
  api,
  type Did,
  fetchOrNull,
  getRequestOptions,
  getUniqueSubjects,
  splitIntoChunks,
  withHandles,
} from "./client";

const REACTORS_PAGE = 30;

type ReactionCounts = Record<ReactionKind, number>;
type ActorReactions = Record<ReactionKind, string | null>;

async function fetchReactionCounts(unique: string[]): Promise<Record<string, ReactionCounts>> {
  "use cache";
  cacheLife("public");
  for (const uri of unique) {
    cacheTag(tags.likes(uri));
    cacheTag(tags.reposts(uri));
  }

  const counts: Record<string, ReactionCounts> = {};
  await Promise.all(
    splitIntoChunks(unique).map(async (batch) => {
      const body = await api.call(
        app.certified.feed.getReactionCounts,
        { subjects: batch as AtUri[] },
        getRequestOptions(),
      );
      for (const item of body.counts) {
        counts[item.subject] = { like: item.likeCount, repost: item.repostCount };
      }
    }),
  );
  return counts;
}

async function fetchActorReactions(
  actor: string,
  unique: string[],
): Promise<Record<string, ActorReactions>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.actorLikes(actor));
  cacheTag(tags.actorReposts(actor));

  const reactions: Record<string, ActorReactions> = {};
  await Promise.all(
    splitIntoChunks(unique).map(async (batch) => {
      const body = await api.call(
        app.certified.feed.getActorReactions,
        { actor: actor as Did, subjects: batch as AtUri[] },
        getRequestOptions(),
      );
      for (const row of body.results) {
        reactions[row.subject] = { like: row.like?.uri ?? null, repost: row.repost?.uri ?? null };
      }
    }),
  );
  return reactions;
}

/**
 * Likes and reposts on each of `subjects` (record AT-URIs): how many, and the
 * acting account's own (`actor` resolves to null when signed out). `actor` is
 * a promise so the counts load while it is being worked out. Cached per set
 * of subjects and per actor. Throws on upstream failure so callers and API
 * routes can surface 503.
 */
export async function getReactions(
  subjects: string[],
  actor: Promise<string | null>,
): Promise<Record<string, Reactions>> {
  const unique = getUniqueSubjects(subjects);
  if (unique.length === 0) return {};
  const [counts, own] = await Promise.all([
    fetchReactionCounts(unique),
    actor.then((did) => (did ? fetchActorReactions(did, unique) : null)),
  ]);
  const reactions: Record<string, Reactions> = {};
  for (const subject of unique) {
    const entry = (kind: ReactionKind) => ({
      count: counts[subject]?.[kind] ?? 0,
      uri: own?.[subject]?.[kind] ?? null,
    });
    reactions[subject] = { like: entry("like"), repost: entry("repost") };
  }
  return reactions;
}

/** Uncached: `actor`'s `kind` reaction on `subject` as the index has it now, or null. */
export async function getIndexedActorReaction(
  actor: string,
  subject: string,
  kind: ReactionKind,
): Promise<{ uri: string; cid: string } | null> {
  const body = await fetchOrNull(app.certified.feed.getActorReactions, {
    params: { actor: actor as Did, subjects: [subject as AtUri] },
  });
  const hit = body?.results[0]?.[kind];
  return hit ? { uri: hit.uri, cid: hit.cid } : null;
}

/** One page of distinct accounts that liked or reposted `subject`, newest first. */
export async function getReactors(
  subject: string,
  kind: ReactionKind,
  cursor?: string,
): Promise<Page<ActorCard> & { total: number }> {
  "use cache";
  cacheLife("public");
  cacheTag(kind === "like" ? tags.likes(subject) : tags.reposts(subject));

  const params = {
    subject: subject as AtUri,
    sortDirection: "desc" as const,
    limit: REACTORS_PAGE,
    cursor,
  };
  const { actors, total, next } =
    kind === "like"
      ? await api.call(app.certified.feed.getLikes, params, getRequestOptions()).then((body) => ({
          actors: body.likes.map(toActorCard),
          total: body.likeCount,
          next: body.cursor,
        }))
      : await api.call(app.certified.feed.getReposts, params, getRequestOptions()).then((body) => ({
          actors: body.reposts.map((view) =>
            toActorCard({ did: view.did, profile: view.profile, organization: view.organization }),
          ),
          total: body.repostCount,
          next: body.cursor,
        }));
  return { items: await withHandles(actors), total, cursor: next ?? null };
}
