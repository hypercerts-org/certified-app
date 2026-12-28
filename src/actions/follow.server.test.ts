import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk/social";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkContext: vi.fn(),
  followAccount: vi.fn(),
  followEntity: vi.fn(),
  unfollowAccount: vi.fn(),
  unfollowEntity: vi.fn(),
  getIndexedFollow: vi.fn(),
  getIndexedEntityFollow: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (...args: unknown[]) => mocks.isMember(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getIndexedFollow: (...args: unknown[]) => mocks.getIndexedFollow(...args),
  getIndexedEntityFollow: (...args: unknown[]) => mocks.getIndexedEntityFollow(...args),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/social")>()),
  followAccount: (...args: unknown[]) => mocks.followAccount(...args),
  followEntity: (...args: unknown[]) => mocks.followEntity(...args),
  unfollowAccount: (...args: unknown[]) => mocks.unfollowAccount(...args),
  unfollowEntity: (...args: unknown[]) => mocks.unfollowEntity(...args),
}));

import { follow, unfollow } from "./follow";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const TARGET = "did:plc:targ11111111111111111111";
const PROJECT_URI = `at://${TARGET}/org.hypercerts.collection/proj1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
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
  it("dispatches account DIDs to followAccount and invalidates both accounts' follow and feed tags", async () => {
    const res = await follow({ repo: USER, subject: TARGET });
    expect(res).toEqual({
      ok: true,
      follow: { uri: `at://${USER}/app.certified.graph.follow/f1`, cid: "bafyf1" },
      indexed: true,
    });
    expect(mocks.followAccount).toHaveBeenCalledWith(
      expect.anything(),
      { subject: { did: TARGET } },
      undefined,
    );
    expect(mocks.followEntity).not.toHaveBeenCalled();
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        `follows:${USER}`,
        `feed:${USER}`,
        `follows:${TARGET}`,
        `feed:${TARGET}`,
      ]),
    );
  });

  it("dispatches project URIs to followEntity via CGS for organizations and invalidates project tags", async () => {
    const res = await follow({ repo: ORG, subject: PROJECT_URI });
    expect(res.ok).toBe(true);
    expect(mocks.followEntity).toHaveBeenCalledWith(
      expect.anything(),
      { subject: { uri: PROJECT_URI } },
      { repo: ORG },
    );
    expect(mocks.followAccount).not.toHaveBeenCalled();
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`follows:${ORG}`, `feed:${ORG}`, `project:${PROJECT_URI}`]),
    );
  });

  it("refuses self-follow and own-project-follow without calling CGS or the SDK", async () => {
    expect(await follow({ repo: USER, subject: USER })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(await follow({ repo: ORG, subject: ORG })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(
      await follow({ repo: USER, subject: `at://${USER}/org.hypercerts.collection/mine` }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(mocks.isMember).not.toHaveBeenCalled();
    expect(mocks.followAccount).not.toHaveBeenCalled();
    expect(mocks.followEntity).not.toHaveBeenCalled();
  });

  it("returns an already-indexed follow without writing a duplicate", async () => {
    const existing = { uri: `at://${USER}/app.certified.graph.follow/old`, cid: "bafyold" };
    mocks.getIndexedFollow.mockResolvedValueOnce(existing);
    expect(await follow({ repo: USER, subject: TARGET })).toEqual({
      ok: true,
      follow: existing,
      indexed: true,
    });
    expect(mocks.followAccount).not.toHaveBeenCalled();
  });

  it("fails closed when the pre-write index check fails", async () => {
    mocks.getIndexedFollow.mockRejectedValueOnce(new Error("API down"));
    expect(await follow({ repo: USER, subject: TARGET })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.followAccount).not.toHaveBeenCalled();
  });
});

describe("unfollow", () => {
  it("deletes both client-known and indexed follow URIs and maps unknown/forbidden failures", async () => {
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

  it("fails closed on index outage when no client URI is known", async () => {
    mocks.getIndexedFollow.mockRejectedValueOnce(new Error("API down"));
    expect(await unfollow({ repo: USER, subject: TARGET, uris: [] })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.unfollowAccount).not.toHaveBeenCalled();
  });

  it("still deletes a client-known follow URI during an index outage", async () => {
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
