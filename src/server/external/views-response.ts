// Read the Views response envelope and validate optional viewer reaction URIs.
import "server-only";

import { l } from "@atproto/lex";
import type { FeedEngagement } from "@/lib/records/feed-grouping";
import { isAtUri } from "@/lib/records/validate";

// These answers aren't typed here yet, so they are read a field at a time.
export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function toWirePage(data: Record<string, unknown>, viewerDid: string) {
  return {
    feed: Array.isArray(data.feed) ? data.feed : [],
    actors: Array.isArray(data.actors) ? data.actors : [],
    records: Array.isArray(data.records) ? data.records : [],
    engagement: toEngagementByUri(Array.isArray(data.engagement) ? data.engagement : [], viewerDid),
    cursor: typeof data.cursor === "string" && data.cursor ? data.cursor : null,
  };
}

const count = l.integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const reaction = l.nullable(l.string({ format: "at-uri" }));
const engagement = l.object({
  uri: l.string({ format: "at-uri" }),
  viewerDid: l.string({ format: "did" }),
  likeCount: count,
  repostCount: count,
  replyCount: count,
  viewerLike: reaction,
  viewerRepost: reaction,
});

function isReaction(value: string | null, did: string, kind: "like" | "repost") {
  return (
    value === null ||
    (value.startsWith(`at://${did}/app.certified.feed.${kind}/`) && isAtUri(value))
  );
}

/** Leave incomplete rows to the existing batched readers. Missing is different from zero. */
function toEngagementByUri(rows: unknown[], viewerDid: string) {
  const result = new Map<string, FeedEngagement>();
  for (const raw of rows) {
    const parsed = engagement.safeParse(raw);
    if (!parsed.success || parsed.value.viewerDid !== viewerDid) continue;
    const { uri, likeCount, repostCount, replyCount, viewerLike, viewerRepost } = parsed.value;
    if (
      !isReaction(viewerLike, viewerDid, "like") ||
      !isReaction(viewerRepost, viewerDid, "repost")
    )
      continue;
    result.set(uri, {
      viewerDid,
      reactions: {
        like: { count: likeCount, uri: viewerLike },
        repost: { count: repostCount, uri: viewerRepost },
      },
      comments: replyCount,
    });
  }
  return result;
}
