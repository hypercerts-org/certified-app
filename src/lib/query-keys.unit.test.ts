import { QueryClient } from "@tanstack/react-query";
import { FIXED_NOW_ISO, FIXED_NOW_MS } from "@test/clock";
import { describe, expect, it } from "vitest";
import type { FeedEngagement, NetworkFeedEntry } from "@/lib/records/feed-grouping";
import {
  chunkNewSubjects,
  commentsBatchQuery,
  HttpError,
  queryKeys,
  reactionsBatchQuery,
  toEventBatchData,
  toFeedBatchData,
} from "./query-keys";

const VIEWER = "did:plc:viewer";
const OTHER = "did:plc:other";
const SUBJ_A = "at://did:plc:author/org.hypercerts.collection/a";
const SUBJ_B = "at://did:plc:author/org.hypercerts.collection/b";
const SUBJ_C = "at://did:plc:author/org.hypercerts.collection/c";

const ACTOR_CARD = {
  did: "did:plc:author",
  handle: "author.certified.one",
  displayName: "Author",
  description: null,
  avatarUrl: null,
  isOrganization: false,
};

const engagement = (viewerDid: string, likes: number, comments: number): FeedEngagement => ({
  viewerDid,
  reactions: {
    like: { count: likes, uri: null },
    repost: { count: 0, uri: null },
  },
  comments,
});

const feedEntry = (uri: string, eng?: FeedEngagement): NetworkFeedEntry => ({
  kind: "collection",
  uri,
  actor: ACTOR_CARD,
  href: `/did:plc:author/project/${uri.split("/").at(-1)}`,
  title: "Project",
  summary: null,
  meta: null,
  imageUrl: null,
  dateLabel: "Jun 15, 2026",
  createdAt: FIXED_NOW_ISO,
  engagement: eng,
});

describe("HttpError", () => {
  it("preserves HTTP status and message on Error instances", () => {
    const defaultErr = new HttpError(409);
    expect(defaultErr).toBeInstanceOf(Error);
    expect(defaultErr.name).toBe("HttpError");
    expect(defaultErr.status).toBe(409);
    expect(defaultErr.message).toBe("Request failed (409)");

    const customErr = new HttpError(404, "Not found");
    expect(customErr.status).toBe(404);
    expect(customErr.message).toBe("Not found");
  });
});

describe("chunkNewSubjects", () => {
  it("deduplicates, drops seen and empty subjects, sorts, and chunks by batchSize", () => {
    const seen = new Set([SUBJ_B]);
    const batches = chunkNewSubjects([SUBJ_C, "", SUBJ_B, SUBJ_A, SUBJ_C], seen, 1);
    expect(batches).toEqual([[SUBJ_A], [SUBJ_C]]);
  });

  it("returns an empty array when every subject was already seen", () => {
    expect(chunkNewSubjects([SUBJ_A, ""], new Set([SUBJ_A]))).toEqual([]);
  });
});

describe("toFeedBatchData and toEventBatchData", () => {
  it("retains only engagement rows belonging to the active viewer", () => {
    const batch = toFeedBatchData(
      [
        feedEntry(SUBJ_A, engagement(VIEWER, 3, 2)),
        feedEntry(SUBJ_B, engagement(OTHER, 9, 4)),
        feedEntry(SUBJ_C),
      ],
      VIEWER,
      FIXED_NOW_MS,
    );

    expect(batch.actor).toBe(VIEWER);
    expect(batch.updatedAt).toBe(FIXED_NOW_MS);
    expect([...batch.rows.keys()]).toEqual([SUBJ_A]);
    expect(batch.rows.get(SUBJ_A)?.comments).toBe(2);
  });

  it("builds event batch seed data filtered to seed.viewer and returns undefined when absent", () => {
    expect(toEventBatchData(undefined)).toBeUndefined();

    const seed = toEventBatchData({
      viewer: VIEWER,
      at: FIXED_NOW_MS,
      rows: [
        [SUBJ_A, engagement(VIEWER, 1, 5)],
        [SUBJ_B, engagement(OTHER, 7, 1)],
      ],
    });
    expect(seed?.actor).toBe(VIEWER);
    expect(seed?.updatedAt).toBe(FIXED_NOW_MS);
    expect([...(seed?.rows.keys() ?? [])]).toEqual([SUBJ_A]);
  });
});

describe("reactionsBatchQuery and commentsBatchQuery", () => {
  it("isolates query keys per viewer and seeds initialData only when all subjects are present", () => {
    const viewerFeed = toFeedBatchData(
      [feedEntry(SUBJ_A, engagement(VIEWER, 2, 4))],
      VIEWER,
      FIXED_NOW_MS,
    );
    const otherFeed = toFeedBatchData(
      [feedEntry(SUBJ_A, engagement(VIEWER, 2, 4))],
      OTHER,
      FIXED_NOW_MS,
    );

    const completeReactions = reactionsBatchQuery([SUBJ_A], viewerFeed);
    const completeComments = commentsBatchQuery([SUBJ_A], viewerFeed);
    expect(completeReactions.queryKey).toEqual(queryKeys.reactionsBatch([VIEWER, SUBJ_A]));
    expect(completeReactions.initialData).toEqual({
      actor: VIEWER,
      reactions: { [SUBJ_A]: engagement(VIEWER, 2, 4).reactions },
    });
    expect(completeReactions.initialDataUpdatedAt).toBe(FIXED_NOW_MS);
    expect(completeComments.initialData).toEqual({
      actor: VIEWER,
      counts: { [SUBJ_A]: 4 },
    });

    // Partial batches do not seed initialData so TanStack Query fetches the full batch.
    expect(reactionsBatchQuery([SUBJ_A, SUBJ_B], viewerFeed).initialData).toBeUndefined();
    expect(commentsBatchQuery([SUBJ_A, SUBJ_B], viewerFeed).initialData).toBeUndefined();

    // A different viewer gets a distinct cache key and never inherits the prior viewer's rows.
    const otherReactions = reactionsBatchQuery([SUBJ_A], otherFeed);
    expect(otherReactions.queryKey).not.toEqual(completeReactions.queryKey);
    expect(otherReactions.initialData).toBeUndefined();

    // Unscoped visitors omit the viewer segment from the query key.
    expect(reactionsBatchQuery([SUBJ_A]).queryKey).toEqual(queryKeys.reactionsBatch([SUBJ_A]));
    expect(commentsBatchQuery([SUBJ_A]).queryKey).toEqual(queryKeys.commentsBatch([SUBJ_A]));
  });

  it("keeps viewer caches isolated inside the same QueryClient", () => {
    const client = new QueryClient();
    const viewerFeed = toFeedBatchData(
      [feedEntry(SUBJ_A, engagement(VIEWER, 2, 4))],
      VIEWER,
      FIXED_NOW_MS,
    );
    const otherFeed = toFeedBatchData([], OTHER, FIXED_NOW_MS);

    const viewerQuery = reactionsBatchQuery([SUBJ_A], viewerFeed);
    const otherQuery = reactionsBatchQuery([SUBJ_A], otherFeed);

    client.setQueryData(viewerQuery.queryKey, viewerQuery.initialData);
    expect(client.getQueryData(viewerQuery.queryKey)).toEqual({
      actor: VIEWER,
      reactions: { [SUBJ_A]: engagement(VIEWER, 2, 4).reactions },
    });
    expect(client.getQueryData(otherQuery.queryKey)).toBeUndefined();
  });
});
