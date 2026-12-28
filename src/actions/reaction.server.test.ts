import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  getIndexedActorReaction: vi.fn(),
  sdkContext: vi.fn(),
  like: vi.fn(),
  unlike: vi.fn(),
  repost: vi.fn(),
  unrepost: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@hypercerts-org/sdk/social", () => ({
  like: (...args: unknown[]) => mocks.like(...args),
  unlike: (...args: unknown[]) => mocks.unlike(...args),
  repost: (...args: unknown[]) => mocks.repost(...args),
  unrepost: (...args: unknown[]) => mocks.unrepost(...args),
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (...args: unknown[]) => mocks.isMember(...args),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getIndexedActorReaction: (...args: unknown[]) => mocks.getIndexedActorReaction(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));

import { addReaction, removeReaction } from "./reaction";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SUBJECT = "at://did:plc:author333333333333333333/org.hypercerts.claim.activity/3k2b";
const LIKE_URI = `at://${USER}/app.certified.feed.like/3k2c`;
const REPOST_URI = `at://${USER}/app.certified.feed.repost/3k2c`;
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.getIndexedActorReaction.mockResolvedValue(null);
  mocks.like.mockResolvedValue({ uri: LIKE_URI, cid: "bafy1" });
  mocks.repost.mockResolvedValue({ uri: REPOST_URI, cid: "bafy2" });
  mocks.unlike.mockResolvedValue(undefined);
  mocks.unrepost.mockResolvedValue(undefined);
});

describe("addReaction", () => {
  it("returns an already-indexed reaction without writing a duplicate", async () => {
    mocks.getIndexedActorReaction.mockResolvedValueOnce({ uri: LIKE_URI, cid: "bafy1" });

    const res = await addReaction({ kind: "like", repo: USER, subject: SUBJECT });

    expect(res).toEqual({ ok: true, uri: LIKE_URI, indexed: true });
    expect(mocks.getIndexedActorReaction).toHaveBeenCalledWith(USER, SUBJECT, "like");
    expect(mocks.like).not.toHaveBeenCalled();
  });

  it("dispatches like to SDK like and expires like tags", async () => {
    const res = await addReaction({ kind: "like", repo: USER, subject: SUBJECT });

    expect(res).toEqual({ ok: true, uri: LIKE_URI, indexed: true });
    expect(mocks.like).toHaveBeenCalledWith({}, { subject: { uri: SUBJECT } }, undefined);
    expect(mocks.repost).not.toHaveBeenCalled();
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`likes:${SUBJECT}`, `actor-likes:${USER}`]),
    );
  });

  it("dispatches repost to SDK repost via CGS for organizations and expires repost tags", async () => {
    const res = await addReaction({ kind: "repost", repo: ORG, subject: SUBJECT });

    expect(res).toEqual({ ok: true, uri: REPOST_URI, indexed: true });
    expect(mocks.repost).toHaveBeenCalledWith({}, { subject: { uri: SUBJECT } }, { repo: ORG });
    expect(mocks.like).not.toHaveBeenCalled();
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`reposts:${SUBJECT}`, `actor-reposts:${ORG}`]),
    );
  });

  it("maps real WriteOutcomeUnknownError to unknown without retrying", async () => {
    mocks.repost.mockRejectedValueOnce(new WriteOutcomeUnknownError("repost", []));

    const res = await addReaction({ kind: "repost", repo: USER, subject: SUBJECT });

    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.repost).toHaveBeenCalledTimes(1);
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });

  it("maps plain transient network Errors to unavailable via real writeFailure", async () => {
    mocks.repost.mockRejectedValueOnce(new Error("network drop"));

    const res = await addReaction({ kind: "repost", repo: USER, subject: SUBJECT });

    expect(res).toMatchObject({ ok: false, reason: "unavailable" });
    expect(mocks.repost).toHaveBeenCalledTimes(1);
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });

  it("fails closed when the pre-write index check fails", async () => {
    mocks.getIndexedActorReaction.mockRejectedValueOnce(new Error("API down"));
    expect(await addReaction({ kind: "like", repo: USER, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.like).not.toHaveBeenCalled();
  });
});

describe("removeReaction", () => {
  it("deletes both client-known and indexed like URIs via unlike", async () => {
    const indexedUri = `at://${USER}/app.certified.feed.like/3k2d`;
    mocks.getIndexedActorReaction.mockResolvedValueOnce({ uri: indexedUri, cid: "bafy3" });

    const res = await removeReaction({
      kind: "like",
      repo: USER,
      subject: SUBJECT,
      uris: [LIKE_URI],
    });

    expect(res).toEqual({ ok: true, uri: null, indexed: true });
    expect(mocks.unlike).toHaveBeenCalledTimes(2);
    expect(mocks.unlike).toHaveBeenCalledWith({}, { like: { uri: LIKE_URI } }, undefined);
    expect(mocks.unlike).toHaveBeenCalledWith({}, { like: { uri: indexedUri } }, undefined);
    expect(mocks.unrepost).not.toHaveBeenCalled();
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`likes:${SUBJECT}`, `actor-likes:${USER}`]),
    );
  });

  it("dispatches repost removal to unrepost and expires repost tags", async () => {
    const res = await removeReaction({
      kind: "repost",
      repo: USER,
      subject: SUBJECT,
      uris: [REPOST_URI],
    });

    expect(res).toEqual({ ok: true, uri: null, indexed: true });
    expect(mocks.unrepost).toHaveBeenCalledWith({}, { repost: { uri: REPOST_URI } }, undefined);
    expect(mocks.unlike).not.toHaveBeenCalled();
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`reposts:${SUBJECT}`, `actor-reposts:${USER}`]),
    );
  });

  it("fails closed during an index outage when no client URI is known", async () => {
    mocks.getIndexedActorReaction.mockRejectedValueOnce(new Error("API down"));
    expect(
      await removeReaction({ kind: "like", repo: USER, subject: SUBJECT, uris: [] }),
    ).toMatchObject({ ok: false, reason: "unavailable" });
    expect(mocks.unlike).not.toHaveBeenCalled();
  });

  it("still deletes a client-known reaction URI during an index outage", async () => {
    mocks.getIndexedActorReaction.mockRejectedValueOnce(new Error("API down"));
    const res = await removeReaction({
      kind: "like",
      repo: USER,
      subject: SUBJECT,
      uris: [LIKE_URI],
    });

    expect(res).toMatchObject({ ok: true, uri: null });
    expect(mocks.unlike).toHaveBeenCalledExactlyOnceWith(
      {},
      { like: { uri: LIKE_URI } },
      undefined,
    );
  });
});
