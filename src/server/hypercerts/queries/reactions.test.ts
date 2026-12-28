import { app } from "@hypercerts-org/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiCall = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("./actors", () => ({ actorCards: vi.fn() }));
vi.mock("./client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./client")>()),
  api: { call: (...args: unknown[]) => apiCall(...args) },
  requestOptions: () => ({}),
}));

const { getReactions } = await import("./reactions");

const ACTOR = "did:plc:user11111111111111111111";
const A = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.claim.activity/a1";
const B = "at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/org.hypercerts.claim.activity/b2";
const LIKE = `at://${ACTOR}/app.certified.feed.like/l1`;

beforeEach(() => {
  vi.clearAllMocks();
  apiCall.mockImplementation(async (method: unknown) =>
    method === app.certified.feed.getReactionCounts
      ? { counts: [{ subject: A, likeCount: 3, repostCount: 1 }] }
      : { results: [{ subject: A, like: { uri: LIKE }, repost: null }] },
  );
});

describe("getReactions", () => {
  it("merges counts with the actor's own reactions, zero for subjects the index doesn't know", async () => {
    expect(await getReactions([B, A, A], Promise.resolve(ACTOR))).toEqual({
      [A]: { like: { count: 3, uri: LIKE }, repost: { count: 1, uri: null } },
      [B]: { like: { count: 0, uri: null }, repost: { count: 0, uri: null } },
    });
    expect(apiCall).toHaveBeenCalledWith(
      app.certified.feed.getReactionCounts,
      { subjects: [A, B] },
      {},
    );
  });

  it("asks only for counts when signed out, and nothing for no subjects", async () => {
    const signedOut = await getReactions([A], Promise.resolve(null));
    expect(signedOut[A].like).toEqual({ count: 3, uri: null });
    expect(apiCall).toHaveBeenCalledTimes(1);

    expect(await getReactions([], Promise.resolve(ACTOR))).toEqual({});
    expect(apiCall).toHaveBeenCalledTimes(1);
  });
});
