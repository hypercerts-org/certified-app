// A later page must not mix another tab's acting account into the current viewer's batches.
import { QueryClient } from "@tanstack/react-query";
import { FIXED_NOW_MS } from "@test/clock";
import { describe, expect, it, vi } from "vitest";
import {
  getCommentsBatchQueryOptions,
  getReactionsBatchQueryOptions,
  HttpError,
  toFeedBatchData,
} from "./query-keys";

const subjects = ["at://did:plc:author/org.hypercerts.collection/project"] as const;
const viewer = "did:plc:viewer" as const;
const feed = toFeedBatchData([], viewer, FIXED_NOW_MS);

describe("engagement batch viewer verification", () => {
  it.each(["did:plc:other", null])("rejects a switch or sign-out to %s with 409", async (actor) => {
    vi.stubGlobal("fetch", async () => Response.json({ actor, reactions: {}, counts: {} }));
    const client = new QueryClient();
    const reactions = getReactionsBatchQueryOptions(subjects, feed);
    const comments = getCommentsBatchQueryOptions(subjects, feed);

    await expect(client.fetchQuery(reactions)).rejects.toMatchObject({ status: 409 });
    await expect(client.fetchQuery(comments)).rejects.toMatchObject({ status: 409 });
    expect(client.getQueryState(reactions.queryKey)?.error).toBeInstanceOf(HttpError);
    expect(client.getQueryState(comments.queryKey)?.error).toBeInstanceOf(HttpError);
    expect(client.getQueryData(reactions.queryKey)).toBeUndefined();
    expect(client.getQueryData(comments.queryKey)).toBeUndefined();
  });

  it.each([viewer, null])("accepts the viewer or an unscoped visitor (%s)", async (actor) => {
    vi.stubGlobal("fetch", async () => Response.json({ actor, reactions: {}, counts: {} }));
    const client = new QueryClient();
    const scope = actor ? feed : undefined;
    await expect(
      client.fetchQuery(getReactionsBatchQueryOptions(subjects, scope)),
    ).resolves.toMatchObject({
      actor,
    });
    await expect(
      client.fetchQuery(getCommentsBatchQueryOptions(subjects, scope)),
    ).resolves.toMatchObject({
      actor,
    });
  });
});
