import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getOAuthSession,
  isMember,
  getIndexedActorReaction,
  sdkContext,
  like,
  unlike,
  repost,
  unrepost,
  waitForIndex,
  updateTag,
  withinRateLimit,
} = vi.hoisted(() => ({
  getOAuthSession: vi.fn(),
  isMember: vi.fn(),
  getIndexedActorReaction: vi.fn(),
  sdkContext: vi.fn(),
  like: vi.fn(),
  unlike: vi.fn(),
  repost: vi.fn(),
  unrepost: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  withinRateLimit: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag }));
vi.mock("@/server/valkey", () => ({ withinRateLimit }));
vi.mock("@hypercerts-org/sdk/social", () => ({ like, unlike, repost, unrepost }));
vi.mock("@/server/auth/dal", () => ({ getOAuthSession }));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember,
}));
vi.mock("@/server/hypercerts/queries", () => ({ getIndexedActorReaction }));
vi.mock("@/server/hypercerts/write/sdk", () => ({
  sdkContext,
  writeTo: (session: { did: string }, repo: string) =>
    repo === session.did ? undefined : { repo },
  writeFailure: () => "unknown",
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({ waitForIndex }));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));

import { addReaction, removeReaction } from "./reaction";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SUBJECT = "at://did:plc:author333333333333333333/org.hypercerts.claim.activity/3k2b";
const LIKE_URI = `at://${USER}/app.certified.feed.like/3k2c`;
const REPOST_URI = `at://${USER}/app.certified.feed.repost/3k2c`;

beforeEach(() => {
  vi.clearAllMocks();
  getOAuthSession.mockResolvedValue({ did: USER });
  isMember.mockResolvedValue(true);
  withinRateLimit.mockResolvedValue(true);
  sdkContext.mockResolvedValue({});
  waitForIndex.mockResolvedValue(true);
  getIndexedActorReaction.mockResolvedValue(null);
});

describe("addReaction & removeReaction", () => {
  it("rejects a malformed kind, repo DID or subject AT-URI before reading the session", async () => {
    const badKind = await addReaction({
      kind: "boost" as "like",
      repo: USER,
      subject: SUBJECT,
    });
    expect(badKind).toMatchObject({ ok: false, reason: "invalid" });
    const badRepo = await addReaction({ kind: "repost", repo: "not-a-did", subject: SUBJECT });
    expect(badRepo).toMatchObject({ ok: false, reason: "invalid" });
    const badSubject = await removeReaction({
      kind: "repost",
      repo: USER,
      subject: "not-a-uri",
      uris: [],
    });
    expect(badSubject).toMatchObject({ ok: false, reason: "invalid" });
    expect(getOAuthSession).not.toHaveBeenCalled();
  });

  it("rejects signed-out requests before touching the SDK", async () => {
    getOAuthSession.mockResolvedValue(null);
    const res = await addReaction({ kind: "like", repo: USER, subject: SUBJECT });
    expect(res).toMatchObject({ ok: false, reason: "signed-out" });
    expect(like).not.toHaveBeenCalled();
  });

  it("rejects reacting for an organization the caller isn't a member of", async () => {
    isMember.mockResolvedValue(false);
    const res = await addReaction({ kind: "repost", repo: ORG, subject: SUBJECT });
    expect(res).toMatchObject({ ok: false, reason: "forbidden" });
    expect(res.ok === false && res.message).toContain("refused the repost");
    expect(repost).not.toHaveBeenCalled();
  });

  it("returns the indexed reaction instead of creating a duplicate", async () => {
    getIndexedActorReaction.mockResolvedValue({ uri: LIKE_URI, cid: "bafy1" });
    const res = await addReaction({ kind: "like", repo: USER, subject: SUBJECT });
    expect(res).toEqual({ ok: true, uri: LIKE_URI, indexed: true });
    expect(getIndexedActorReaction).toHaveBeenCalledWith(USER, SUBJECT, "like");
    expect(like).not.toHaveBeenCalled();
  });

  it("likes through the SDK and expires the like tags", async () => {
    like.mockResolvedValue({ uri: LIKE_URI, cid: "bafy2" });
    const res = await addReaction({ kind: "like", repo: USER, subject: SUBJECT });
    expect(res).toEqual({ ok: true, uri: LIKE_URI, indexed: true });
    expect(like).toHaveBeenCalledWith({}, { subject: { uri: SUBJECT } }, undefined);
    expect(updateTag.mock.calls.flat()).toEqual([`likes:${SUBJECT}`, `actor-likes:${USER}`]);
  });

  it("reposts for an organization through the SDK and expires the repost tags", async () => {
    repost.mockResolvedValue({ uri: REPOST_URI, cid: "bafy2" });
    const res = await addReaction({ kind: "repost", repo: ORG, subject: SUBJECT });
    expect(res).toEqual({ ok: true, uri: REPOST_URI, indexed: true });
    expect(repost).toHaveBeenCalledWith({}, { subject: { uri: SUBJECT } }, { repo: ORG });
    expect(updateTag.mock.calls.flat()).toEqual([`reposts:${SUBJECT}`, `actor-reposts:${ORG}`]);
  });

  it("reports an unknown write outcome as unknown without retrying", async () => {
    repost.mockRejectedValue(new Error("network drop"));
    const res = await addReaction({ kind: "repost", repo: USER, subject: SUBJECT });
    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(repost).toHaveBeenCalledTimes(1);
  });

  it("removes both the known URIs and the indexed one", async () => {
    const indexedUri = `at://${USER}/app.certified.feed.like/3k2d`;
    getIndexedActorReaction.mockResolvedValue({ uri: indexedUri, cid: "bafy3" });
    const res = await removeReaction({
      kind: "like",
      repo: USER,
      subject: SUBJECT,
      uris: [LIKE_URI],
    });
    expect(res).toEqual({ ok: true, uri: null, indexed: true });
    expect(unlike).toHaveBeenCalledTimes(2);
    expect(unlike).toHaveBeenCalledWith({}, { like: { uri: LIKE_URI } }, undefined);
    expect(unrepost).not.toHaveBeenCalled();
    expect(updateTag).toHaveBeenCalledWith(`likes:${SUBJECT}`);
  });

  it("undoes a repost with unrepost and expires the repost tags", async () => {
    const res = await removeReaction({
      kind: "repost",
      repo: USER,
      subject: SUBJECT,
      uris: [REPOST_URI],
    });
    expect(res).toEqual({ ok: true, uri: null, indexed: true });
    expect(unrepost).toHaveBeenCalledWith({}, { repost: { uri: REPOST_URI } }, undefined);
    expect(updateTag.mock.calls.flat()).toEqual([`reposts:${SUBJECT}`, `actor-reposts:${USER}`]);
  });

  it("fails closed when the index check fails on addReaction or removeReaction", async () => {
    getIndexedActorReaction.mockRejectedValueOnce(new Error("API down"));
    expect(await addReaction({ kind: "like", repo: USER, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(like).not.toHaveBeenCalled();

    getIndexedActorReaction.mockRejectedValueOnce(new Error("API down"));
    expect(
      await removeReaction({ kind: "like", repo: USER, subject: SUBJECT, uris: [] }),
    ).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(unlike).not.toHaveBeenCalled();
  });

  it("rejects adding and removing reactions when rate-limited without calling the SDK", async () => {
    withinRateLimit.mockResolvedValue(false);

    expect(await addReaction({ kind: "like", repo: USER, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(
      await removeReaction({ kind: "repost", repo: USER, subject: SUBJECT, uris: [REPOST_URI] }),
    ).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(withinRateLimit).toHaveBeenCalledWith(`write:reaction:${USER}`, 120);
    expect(like).not.toHaveBeenCalled();
    expect(unrepost).not.toHaveBeenCalled();
  });

  // Deleting a record the browser named can't duplicate anything, so an outage mustn't stop it.
  it("still removes a known reaction while the index is down", async () => {
    getIndexedActorReaction.mockRejectedValueOnce(new Error("API down"));
    expect(
      await removeReaction({ kind: "like", repo: USER, subject: SUBJECT, uris: [LIKE_URI] }),
    ).toMatchObject({ ok: true, uri: null });
    expect(unlike).toHaveBeenCalledExactlyOnceWith({}, { like: { uri: LIKE_URI } }, undefined);
  });
});
