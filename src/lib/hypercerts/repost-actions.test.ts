import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getOAuthSession,
  mayPublish,
  getIndexedActorRepost,
  sdkContext,
  repost,
  unrepost,
  waitForIndex,
  updateTag,
} = vi.hoisted(() => ({
  getOAuthSession: vi.fn(),
  mayPublish: vi.fn(),
  getIndexedActorRepost: vi.fn(),
  sdkContext: vi.fn(),
  repost: vi.fn(),
  unrepost: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag }));
vi.mock("@hypercerts-org/sdk/social", () => ({ repost, unrepost }));
vi.mock("@/lib/auth/dal", () => ({ getOAuthSession }));
vi.mock("@/lib/cgs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cgs")>()),
  isMember: mayPublish,
}));
vi.mock("@/lib/hypercerts/queries", () => ({ getIndexedActorRepost }));
vi.mock("@/lib/hypercerts/sdk", () => ({
  sdkContext,
  writeTo: (session: { did: string }, repo: string) =>
    repo === session.did ? undefined : { repo },
  writeFailure: () => "unknown",
}));
vi.mock("@/lib/hypercerts/index-wait", () => ({ waitForIndex }));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));

import { repostRecord, unrepostRecord } from "./repost-actions";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SUBJECT = "at://did:plc:author333333333333333333/org.hypercerts.collection/3k2b";
const REPOST_URI = `at://${USER}/app.certified.feed.repost/3k2c`;

describe("repostRecord & unrepostRecord", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOAuthSession.mockResolvedValue({ did: USER });
    mayPublish.mockResolvedValue(true);
    sdkContext.mockResolvedValue({});
    waitForIndex.mockResolvedValue(true);
  });

  it("rejects malformed repo DIDs or subject AT-URIs before reading session", async () => {
    const badRepo = await repostRecord({ repo: "not-a-did", subject: SUBJECT });
    expect(badRepo).toMatchObject({ ok: false, reason: "invalid" });
    const badSubj = await unrepostRecord({ repo: USER, subject: "not-a-uri", uris: [] });
    expect(badSubj).toMatchObject({ ok: false, reason: "invalid" });
    expect(getOAuthSession).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated requests before touching the SDK", async () => {
    getOAuthSession.mockResolvedValue(null);
    const res = await repostRecord({ repo: USER, subject: SUBJECT });
    expect(res).toMatchObject({ ok: false, reason: "signed-out" });
    expect(repost).not.toHaveBeenCalled();
  });

  it("rejects reposting for an organization when caller lacks CGS membership", async () => {
    mayPublish.mockResolvedValue(false);
    const res = await repostRecord({ repo: ORG, subject: SUBJECT });
    expect(res).toMatchObject({ ok: false, reason: "forbidden" });
    expect(repost).not.toHaveBeenCalled();
  });

  it("returns an existing indexed repost without creating a duplicate", async () => {
    getIndexedActorRepost.mockResolvedValue({ uri: REPOST_URI, cid: "bafy1" });
    const res = await repostRecord({ repo: USER, subject: SUBJECT });
    expect(res).toEqual({ ok: true, repostUri: REPOST_URI, indexed: true });
    expect(repost).not.toHaveBeenCalled();
  });

  it("creates a repost via SDK and expires subject and actor repost tags", async () => {
    getIndexedActorRepost.mockResolvedValue(null);
    repost.mockResolvedValue({ uri: REPOST_URI, cid: "bafy2" });
    const res = await repostRecord({ repo: USER, subject: SUBJECT });
    expect(res).toEqual({ ok: true, repostUri: REPOST_URI, indexed: true });
    expect(repost).toHaveBeenCalledWith({}, { subject: { uri: SUBJECT } }, undefined);
    expect(updateTag).toHaveBeenCalledWith(`reposts:${SUBJECT}`);
    expect(updateTag).toHaveBeenCalledWith(`actor-reposts:${USER}`);
  });

  it("reports an unknown write outcome as unknown without retrying", async () => {
    getIndexedActorRepost.mockResolvedValue(null);
    repost.mockRejectedValue(new Error("network drop"));
    const res = await repostRecord({ repo: USER, subject: SUBJECT });
    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(repost).toHaveBeenCalledTimes(1);
  });

  it("removes both optimistic URIs and indexed reposts on unrepost", async () => {
    const indexedUri = `at://${USER}/app.certified.feed.repost/3k2d`;
    getIndexedActorRepost.mockResolvedValue({ uri: indexedUri, cid: "bafy3" });
    unrepost.mockResolvedValue(undefined);
    const res = await unrepostRecord({ repo: USER, subject: SUBJECT, uris: [REPOST_URI] });
    expect(res).toEqual({ ok: true, repostUri: null, indexed: true });
    expect(unrepost).toHaveBeenCalledTimes(2);
    expect(updateTag).toHaveBeenCalledWith(`reposts:${SUBJECT}`);
    expect(updateTag).toHaveBeenCalledWith(`actor-reposts:${USER}`);
  });
});
