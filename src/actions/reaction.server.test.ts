import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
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
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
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
vi.mock("@/server/valkey", () => ({
  countInWindow: (...args: unknown[]) => mocks.countInWindow(...args),
  StoreUnavailableError: class StoreUnavailableError extends Error {},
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

import { SIGN_IN_DOESNT_ALLOW, tooFast } from "@/server/hypercerts/write/write-messages";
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
  mocks.countInWindow.mockResolvedValue(1);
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
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`likes:${SUBJECT}`, `actor-likes:${USER}`]);
  });

  it("dispatches repost to SDK repost via CGS for organizations and expires repost tags", async () => {
    const res = await addReaction({ kind: "repost", repo: ORG, subject: SUBJECT });

    expect(res).toEqual({ ok: true, uri: REPOST_URI, indexed: true });
    expect(mocks.repost).toHaveBeenCalledWith({}, { subject: { uri: SUBJECT } }, { repo: ORG });
    expect(mocks.like).not.toHaveBeenCalled();
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `reposts:${SUBJECT}`,
      `actor-reposts:${ORG}`,
    ]);
  });

  it("reports a lost connection as unknown, without retrying", async () => {
    mocks.repost.mockRejectedValueOnce(new WriteOutcomeUnknownError("repost", []));
    const res = await addReaction({ kind: "repost", repo: USER, subject: SUBJECT });
    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.repost).toHaveBeenCalledTimes(1);
  });

  it("reports a failure before anything was sent as unavailable", async () => {
    mocks.sdkContext.mockRejectedValueOnce(new Error("no signing key"));
    const res = await addReaction({ kind: "repost", repo: USER, subject: SUBJECT });
    expect(res).toMatchObject({ ok: false, reason: "unavailable" });
    expect(mocks.repost).not.toHaveBeenCalled();
  });

  it("says which reaction a group refused", async () => {
    mocks.isMember.mockResolvedValue(false);
    expect(await addReaction({ kind: "repost", repo: ORG, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "forbidden",
      message: expect.stringContaining("refused the repost"),
    });
    expect(await addReaction({ kind: "like", repo: ORG, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "forbidden",
      message: expect.stringContaining("refused the like"),
    });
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
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`likes:${SUBJECT}`, `actor-likes:${USER}`]);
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
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `reposts:${SUBJECT}`,
      `actor-reposts:${USER}`,
    ]);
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

  it("blames the sign-in when undoing a personal reaction is refused, and the role for a group's", async () => {
    mocks.unlike.mockRejectedValue(
      new WriteRejectedError("no", [], { status: 403, code: "Forbidden" }),
    );
    const undo = (repo: string) =>
      removeReaction({ kind: "like", repo, subject: SUBJECT, uris: [LIKE_URI] });
    expect(await undo(USER)).toEqual({
      ok: false,
      reason: "forbidden",
      message: SIGN_IN_DOESNT_ALLOW,
    });
    expect(await undo(ORG)).toMatchObject({
      ok: false,
      reason: "forbidden",
      message: expect.stringContaining("admins and owners"),
    });
  });
});

describe("input", () => {
  const input = { kind: "repost" as const, repo: USER, subject: SUBJECT, uris: [] as string[] };

  it.each([
    ["an unknown kind", { ...input, kind: "boost" as "like" }],
    ["a repo that isn't a DID", { ...input, repo: "not-a-did" }],
    ["a subject that isn't an AT-URI", { ...input, subject: "not-a-uri" }],
  ])("refuses %s before reading the session", async (_, malformed) => {
    expect(await addReaction(malformed)).toMatchObject({ ok: false, reason: "invalid" });
    expect(await removeReaction(malformed)).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed URIs", ["not-a-uri"]],
    ["more than five URIs", Array(6).fill(REPOST_URI)],
  ])("refuses %s to undo before reading the session", async (_, uris) => {
    expect(await removeReaction({ ...input, uris })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });
});

describe("rate limit", () => {
  it.each([
    ["addReaction", () => addReaction({ kind: "like", repo: USER, subject: SUBJECT })],
    [
      "removeReaction",
      () => removeReaction({ kind: "repost", repo: USER, subject: SUBJECT, uris: [REPOST_URI] }),
    ],
  ])("lets %s write 120 times a minute, then refuses without writing", async (_, act) => {
    mocks.countInWindow.mockResolvedValue(120);
    expect(await act()).toMatchObject({ ok: true });
    expect(mocks.countInWindow).toHaveBeenCalledExactlyOnceWith(`write:reaction:${USER}`, 60, 1);

    mocks.like.mockClear();
    mocks.unrepost.mockClear();
    mocks.countInWindow.mockResolvedValue(121);
    expect(await act()).toEqual(tooFast());
    expect(mocks.like).not.toHaveBeenCalled();
    expect(mocks.unrepost).not.toHaveBeenCalled();
  });
});
