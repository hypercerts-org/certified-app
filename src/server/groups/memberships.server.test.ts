import type { OAuthSession } from "@atproto/oauth-client-node";
import { FIXED_NOW_ISO } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", () => ({ cache: <T extends (...args: never[]) => unknown>(fn: T) => fn }));
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  readOAuthSession: vi.fn(),
  readCachedMemberships: vi.fn(),
  getMembershipsForDisplay: vi.fn(),
  readCachedGroupMembers: vi.fn(),
  getGroupMembersForDisplay: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/auth/dal", () => ({
  getUser: () => mocks.getUser(),
  readOAuthSession: () => mocks.readOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/groups/cgs-members")>();
  return {
    ...actual,
    readCachedMemberships: (...args: unknown[]) => mocks.readCachedMemberships(...args),
    getMembershipsForDisplay: (...args: unknown[]) => mocks.getMembershipsForDisplay(...args),
    readCachedGroupMembers: (...args: unknown[]) => mocks.readCachedGroupMembers(...args),
    getGroupMembersForDisplay: (...args: unknown[]) => mocks.getGroupMembersForDisplay(...args),
  };
});
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import { canEditAccount, getGroupMembers, getMemberships } from "./memberships";

const USER = "did:plc:user11111111111111111111";
const ORG_ADMIN = "did:plc:admn11111111111111111111";
const ORG_OWNER = "did:plc:ownr11111111111111111111";
const ORG_MEMBER = "did:plc:memb11111111111111111111";
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ did: USER });
  mocks.readOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.readCachedMemberships.mockResolvedValue([
    { groupDid: ORG_ADMIN, role: "admin" },
    { groupDid: ORG_OWNER, role: "owner" },
    { groupDid: ORG_MEMBER, role: "member" },
  ]);
  mocks.getMembershipsForDisplay.mockResolvedValue([{ groupDid: ORG_ADMIN, role: "owner" }]);
  mocks.readCachedGroupMembers.mockResolvedValue([
    { did: USER, role: "owner", addedAt: FIXED_NOW_ISO },
  ]);
  mocks.getGroupMembersForDisplay.mockResolvedValue([
    { did: USER, role: "admin", addedAt: FIXED_NOW_ISO },
  ]);
});

describe("getMemberships & getGroupMembers display-cache bridge", () => {
  it("serves display-cache hits without restoring the OAuth session", async () => {
    expect(await getMemberships()).toHaveLength(3);
    expect(await getGroupMembers(ORG_ADMIN)).toHaveLength(1);
    expect(mocks.readOAuthSession).not.toHaveBeenCalled();
    expect(mocks.getMembershipsForDisplay).not.toHaveBeenCalled();
    expect(mocks.getGroupMembersForDisplay).not.toHaveBeenCalled();
  });

  // A cached roster of a group they have left, or never belonged to.
  it("asks CGS instead of showing a cached roster to a caller who isn't on it", async () => {
    mocks.readCachedGroupMembers.mockResolvedValue([
      { did: "did:plc:someoneelse11111111111111", role: "owner", addedAt: FIXED_NOW_ISO },
    ]);
    mocks.getGroupMembersForDisplay.mockRejectedValue(new Error("Not a member"));

    await expect(getGroupMembers(ORG_ADMIN)).rejects.toThrow("Not a member");
    expect(mocks.getGroupMembersForDisplay).toHaveBeenCalledWith(FAKE_SESSION, ORG_ADMIN);
  });

  it("returns null without touching caches or OAuth when signed out", async () => {
    mocks.getUser.mockResolvedValue(null);

    expect(await getMemberships()).toBeNull();
    expect(await getGroupMembers(ORG_ADMIN)).toBeNull();
    expect(mocks.readCachedMemberships).not.toHaveBeenCalled();
    expect(mocks.readCachedGroupMembers).not.toHaveBeenCalled();
    expect(mocks.readOAuthSession).not.toHaveBeenCalled();
  });

  it("restores OAuth on cache miss and propagates expired without logging cache misses as errors", async () => {
    mocks.readCachedMemberships.mockResolvedValueOnce(undefined);
    expect(await getMemberships()).toEqual([{ groupDid: ORG_ADMIN, role: "owner" }]);
    expect(mocks.readOAuthSession).toHaveBeenCalledTimes(1);
    expect(mocks.logError).not.toHaveBeenCalled();

    mocks.readCachedMemberships.mockResolvedValueOnce(undefined);
    mocks.readOAuthSession.mockResolvedValueOnce("expired");
    expect(await getMemberships()).toBe("expired");

    mocks.readCachedGroupMembers.mockResolvedValueOnce(undefined);
    mocks.readOAuthSession.mockResolvedValueOnce("expired");
    expect(await getGroupMembers(ORG_ADMIN)).toBe("expired");
    expect(mocks.logError).not.toHaveBeenCalled();
  });
});

describe("canEditAccount", () => {
  it("allows own account and org admins/owners, denying regular members and signed-out visitors", async () => {
    expect(await canEditAccount(USER)).toBe(true);
    expect(await canEditAccount(ORG_ADMIN)).toBe(true);
    expect(await canEditAccount(ORG_OWNER)).toBe(true);
    expect(await canEditAccount(ORG_MEMBER)).toBe(false);

    mocks.getUser.mockResolvedValueOnce(null);
    expect(await canEditAccount(USER)).toBe(false);
  });
});
