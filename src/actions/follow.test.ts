import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk/social";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  mayPublish: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  followAccount: vi.fn(),
  followEntity: vi.fn(),
  unfollowAccount: vi.fn(),
  unfollowEntity: vi.fn(),
  getIndexedFollow: vi.fn(),
  getIndexedEntityFollow: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  withinRateLimit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/valkey", () => ({
  withinRateLimit: (...args: unknown[]) => mocks.withinRateLimit(...args),
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (...args: unknown[]) => mocks.mayPublish(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getIndexedFollow: (...args: unknown[]) => mocks.getIndexedFollow(...args),
  getIndexedEntityFollow: (...args: unknown[]) => mocks.getIndexedEntityFollow(...args),
}));
vi.mock("@hypercerts-org/sdk/social", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/social")>();
  return {
    ...actual,
    followAccount: (...args: unknown[]) => mocks.followAccount(...args),
    followEntity: (...args: unknown[]) => mocks.followEntity(...args),
    unfollowAccount: (...args: unknown[]) => mocks.unfollowAccount(...args),
    unfollowEntity: (...args: unknown[]) => mocks.unfollowEntity(...args),
  };
});

const { follow, unfollow } = await import("./follow");

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const TARGET = "did:plc:targ11111111111111111111";
const PROJECT_URI = `at://${TARGET}/org.hypercerts.collection/proj1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.mayPublish.mockResolvedValue(true);
  mocks.withinRateLimit.mockResolvedValue(true);
  mocks.getIndexedFollow.mockResolvedValue(null);
  mocks.getIndexedEntityFollow.mockResolvedValue(null);
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.followAccount.mockResolvedValue({
    uri: `at://${USER}/app.certified.graph.follow/f1`,
    cid: "bafyf1",
  });
  mocks.followEntity.mockResolvedValue({
    uri: `at://${ORG}/app.certified.graph.entityFollow/ef1`,
    cid: "bafyef1",
  });
  mocks.unfollowAccount.mockResolvedValue(undefined);
  mocks.unfollowEntity.mockResolvedValue(undefined);
});

describe("follow", () => {
  it("follows an account using explicit repo and expires both accounts' tags", async () => {
    const res = await follow({ repo: USER, subject: TARGET });
    expect(res).toEqual({
      ok: true,
      follow: { uri: `at://${USER}/app.certified.graph.follow/f1`, cid: "bafyf1" },
      indexed: true,
    });
    expect(mocks.mayPublish).toHaveBeenCalledWith(FAKE_SESSION, USER);
    expect(mocks.followAccount).toHaveBeenCalledWith(
      expect.anything(),
      { subject: { did: TARGET } },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `follows:${USER}`,
      `feed:${USER}`,
      `follows:${TARGET}`,
      `feed:${TARGET}`,
    ]);
  });

  it("routes organization project follows through CGS using WriteOptions.repo", async () => {
    const res = await follow({ repo: ORG, subject: PROJECT_URI });
    expect(res.ok).toBe(true);
    expect(mocks.followEntity).toHaveBeenCalledWith(
      expect.anything(),
      { subject: { uri: PROJECT_URI } },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `follows:${ORG}`,
      `feed:${ORG}`,
      `project:${PROJECT_URI}`,
    ]);
  });

  it("rejects self-follow, non-members, and invalid inputs before writing", async () => {
    expect(await follow({ repo: USER, subject: USER })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(
      await follow({ repo: USER, subject: `at://${USER}/org.hypercerts.collection/mine` }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    mocks.mayPublish.mockResolvedValueOnce(false);
    expect(await follow({ repo: ORG, subject: TARGET })).toMatchObject({
      ok: false,
      reason: "forbidden",
    });
    expect(mocks.followAccount).not.toHaveBeenCalled();
  });

  it("refuses malformed arguments from the browser", async () => {
    const followRefused = {
      ok: false,
      reason: "invalid",
      message: "This account can't be followed.",
    };
    for (const input of [null, { repo: "alice", subject: TARGET }, { repo: USER, subject: 1 }]) {
      expect(await follow(input as never)).toEqual(followRefused);
    }
    expect(await unfollow({ repo: USER, subject: TARGET, uris: [1 as never] })).toEqual({
      ok: false,
      reason: "invalid",
      message: "This follow couldn't be undone.",
    });
    expect(mocks.unfollowAccount).not.toHaveBeenCalled();
  });

  // An organization following itself is a bad request, whatever CGS would say.
  it("refuses an organization following itself without asking CGS", async () => {
    expect(await follow({ repo: ORG, subject: ORG })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.mayPublish).not.toHaveBeenCalled();
  });

  it("returns an already-indexed follow instead of writing a duplicate", async () => {
    const existing = { uri: `at://${USER}/app.certified.graph.follow/old`, cid: "bafyold" };
    mocks.getIndexedFollow.mockResolvedValueOnce(existing);
    expect(await follow({ repo: USER, subject: TARGET })).toEqual({
      ok: true,
      follow: existing,
      indexed: true,
    });
    expect(mocks.followAccount).not.toHaveBeenCalled();
  });
});

describe("unfollow", () => {
  it("deletes client-known and indexed follow URIs and maps unknown/forbidden failures", async () => {
    const known = `at://${USER}/app.certified.graph.follow/k1`;
    const indexed = `at://${USER}/app.certified.graph.follow/i2`;
    mocks.getIndexedFollow.mockResolvedValueOnce({ uri: indexed, cid: "bafyi2" });

    expect(await unfollow({ repo: USER, subject: TARGET, uris: [known] })).toEqual({
      ok: true,
      follow: null,
      indexed: true,
    });
    expect(mocks.unfollowAccount).toHaveBeenCalledTimes(2);

    mocks.unfollowAccount.mockRejectedValueOnce(
      new WriteOutcomeUnknownError("unfollowAccount", []),
    );
    expect(await unfollow({ repo: USER, subject: TARGET, uris: [known] })).toMatchObject({
      ok: false,
      reason: "unknown",
    });

    mocks.unfollowAccount.mockRejectedValueOnce(
      new WriteRejectedError("unfollowAccount", [], { status: 403, code: "Forbidden" }),
    );
    const forbidden = await unfollow({ repo: ORG, subject: TARGET, uris: [known] });
    expect(forbidden).toMatchObject({ ok: false, reason: "forbidden" });
    if (!forbidden.ok) expect(forbidden.message).toContain("admins and owners");
  });

  it("fails closed when the index check fails on follow or unfollow", async () => {
    mocks.getIndexedFollow.mockRejectedValueOnce(new Error("API down"));
    expect(await follow({ repo: USER, subject: TARGET })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.followAccount).not.toHaveBeenCalled();

    mocks.getIndexedFollow.mockRejectedValueOnce(new Error("API down"));
    expect(await unfollow({ repo: USER, subject: TARGET, uris: [] })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.unfollowAccount).not.toHaveBeenCalled();
  });

  it("rejects follow and unfollow when rate-limited without calling the SDK", async () => {
    mocks.withinRateLimit.mockResolvedValue(false);

    expect(await follow({ repo: USER, subject: TARGET })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(await unfollow({ repo: USER, subject: TARGET, uris: [] })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.withinRateLimit).toHaveBeenCalledWith(`write:follow:${USER}`, 60);
    expect(mocks.followAccount).not.toHaveBeenCalled();
    expect(mocks.unfollowAccount).not.toHaveBeenCalled();
  });

  // Deleting a record the browser named can't duplicate anything, so an outage mustn't stop it.
  it("still deletes a known follow while the index is down", async () => {
    const known = `at://${USER}/app.certified.graph.follow/k1`;
    mocks.getIndexedFollow.mockRejectedValueOnce(new Error("API down"));
    mocks.waitForIndex.mockResolvedValueOnce(false);
    expect(await unfollow({ repo: USER, subject: TARGET, uris: [known] })).toEqual({
      ok: true,
      follow: null,
      indexed: false,
    });
    expect(mocks.unfollowAccount).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { follow: { uri: known } },
      undefined,
    );
  });
});
