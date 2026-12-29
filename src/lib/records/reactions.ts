// Likes and reposts: the two reactions any record can get. The index answers
// both together (`app.certified.feed.getReactionCounts`, `getActorReactions`),
// so the app reads, batches and caches them together too.

import type { AtUri } from "@/lib/records/identifiers";

const REACTION_KINDS = ["like", "repost"] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

/** One reaction on a record: how many, and the acting account's own (its URI), if any. */
export type ReactionEntry = { count: number; uri: AtUri | null };
export type Reactions = Record<ReactionKind, ReactionEntry>;

export const NO_REACTIONS: Reactions = {
  like: { count: 0, uri: null },
  repost: { count: 0, uri: null },
};

export function isReactionKind(value: unknown): value is ReactionKind {
  return REACTION_KINDS.includes(value as ReactionKind);
}
