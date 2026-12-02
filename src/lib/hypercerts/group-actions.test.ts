import type { OAuthSession } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  registerGroup: vi.fn(),
  forgetMemberships: vi.fn(),
  forgetGroupMembers: vi.fn(),
  addGroupMember: vi.fn(),
  removeGroupMember: vi.fn(),
  setGroupMemberRole: vi.fn(),
  setGroupSettings: vi.fn(),
  createOrganization: vi.fn(),
  resolveAccountDid: vi.fn(),
  updateTag: vi.fn(),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/lib/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/lib/cgs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cgs")>();
  return {
    ...actual,
    registerGroup: (...args: unknown[]) => mocks.registerGroup(...args),
    forgetMemberships: (...args: unknown[]) => mocks.forgetMemberships(...args),
    forgetGroupMembers: (...args: unknown[]) => mocks.forgetGroupMembers(...args),
    addGroupMember: (...args: unknown[]) => mocks.addGroupMember(...args),
    removeGroupMember: (...args: unknown[]) => mocks.removeGroupMember(...args),
    setGroupMemberRole: (...args: unknown[]) => mocks.setGroupMemberRole(...args),
    setGroupSettings: (...args: unknown[]) => mocks.setGroupSettings(...args),
  };
});
vi.mock("@hypercerts-org/sdk/organization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/organization")>();
  return {
    ...actual,
    createOrganization: (...args: unknown[]) => mocks.createOrganization(...args),
  };
});
vi.mock("@/lib/hypercerts/index-wait", () => ({ waitForIndex: vi.fn(async () => true) }));
vi.mock("@/lib/hypercerts/queries", () => ({
  getActorCards: vi.fn(async () => []),
  getIndexedProfile: vi.fn(async () => null),
}));
vi.mock("@/lib/hypercerts/resolve-target", () => ({
  resolveAccountDid: (...args: unknown[]) => mocks.resolveAccountDid(...args),
}));

const { createGroup, addMember, removeMember, changeMemberRole, setMembershipVisibility } =
  await import("./group-actions");
const { XrpcResponseError } = await import("@atproto/lex");

/** CGS's answer with this status and error name. */
const cgsError = (status: number, error: string) =>
  new XrpcResponseError({} as never, new Response(null, { status }), {
    encoding: "application/json",
    body: { error, message: error },
  });

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const MEMBER = "did:plc:mem111111111111111111111";
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.forgetMemberships.mockResolvedValue(undefined);
  mocks.forgetGroupMembers.mockResolvedValue(undefined);
  mocks.registerGroup.mockResolvedValue({
    groupDid: ORG,
    handle: "forest-co.certified.one",
    accountPassword: "secret-one-time-password",
  });
  mocks.createOrganization.mockResolvedValue({
    uri: `at://${ORG}/app.certified.actor.organization/self`,
    cid: "bafyorg",
    profile: {
      uri: `at://${ORG}/app.certified.actor.profile/self`,
      cid: "bafyprof",
      created: true,
    },
  });
  mocks.resolveAccountDid.mockResolvedValue(MEMBER);
  mocks.addGroupMember.mockResolvedValue({ memberDid: MEMBER, role: "admin" });
  mocks.removeGroupMember.mockResolvedValue(undefined);
  mocks.setGroupMemberRole.mockResolvedValue({ memberDid: MEMBER, role: "member" });
});

describe("createGroup", () => {
  it("sends the bare handle label to CGS (stripping the default PDS suffix) and initializes organization via SDK", async () => {
    const res = await createGroup({
      handle: "forest-co.certified.one",
      displayName: "Forest Collective",
      description: "Stewardship network",
      email: "team@forest.example",
    });

    expect(res).toEqual({
      ok: true,
      groupDid: ORG,
      handle: "forest-co.certified.one",
      accountPassword: "secret-one-time-password",
      href: `/${ORG}/workspace`,
      profileNote: undefined,
    });
    expect(mocks.registerGroup).toHaveBeenCalledWith(FAKE_SESSION, {
      handle: "forest-co",
      email: "team@forest.example",
    });
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(USER);
    expect(mocks.createOrganization).toHaveBeenCalledWith(
      expect.anything(),
      {
        organization: {},
        profileIfMissing: {
          displayName: "Forest Collective",
          description: "Stewardship network",
        },
      },
      { repo: ORG },
    );
  });

  it("still returns the one-time password if initial organization record fails", async () => {
    mocks.createOrganization.mockRejectedValueOnce(new Error("pds busy"));
    const res = await createGroup({ handle: "forest-co" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.accountPassword).toBe("secret-one-time-password");
      expect(res.profileNote).toContain("edit it from the workspace");
    }
  });

  it("rejects invalid handles and emails before calling CGS", async () => {
    expect(await createGroup({ handle: "bad handle!" })).toMatchObject({ ok: false });
    expect(await createGroup({ handle: "good-org", email: "not-an-email" })).toMatchObject({
      ok: false,
    });
    expect(mocks.registerGroup).not.toHaveBeenCalled();
  });
});

describe("group member management", () => {
  it("adds, updates role, and removes a member while clearing their membership cache", async () => {
    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "admin" })).toEqual({
      ok: true,
    });
    expect(mocks.addGroupMember).toHaveBeenCalledWith(FAKE_SESSION, ORG, MEMBER, "admin");
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);

    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "member" })).toEqual({
      ok: true,
    });
    expect(mocks.setGroupMemberRole).toHaveBeenCalledWith(FAKE_SESSION, ORG, MEMBER, "member");

    expect(await removeMember(ORG, MEMBER)).toEqual({ ok: true });
    expect(mocks.removeGroupMember).toHaveBeenCalledWith(FAKE_SESSION, ORG, MEMBER, {
      eraseHistory: false,
    });
  });

  it("erases a member's history only when asked to, with a boolean", async () => {
    expect(await removeMember(ORG, MEMBER, { eraseHistory: true })).toEqual({ ok: true });
    expect(mocks.removeGroupMember).toHaveBeenCalledTimes(1);
    expect(mocks.removeGroupMember).toHaveBeenCalledWith(FAKE_SESSION, ORG, MEMBER, {
      eraseHistory: true,
    });

    // From the browser: anything but a boolean is refused before CGS is called.
    mocks.removeGroupMember.mockClear();
    for (const eraseHistory of ["true", 1, null]) {
      expect(
        await removeMember(ORG, MEMBER, { eraseHistory } as unknown as { eraseHistory: boolean }),
      ).toMatchObject({ ok: false });
    }
    expect(mocks.removeGroupMember).not.toHaveBeenCalled();
  });

  it("says who may erase history when CGS refuses it", async () => {
    mocks.removeGroupMember.mockRejectedValueOnce(cgsError(403, "Forbidden"));
    const result = await removeMember(ORG, MEMBER, { eraseHistory: true });
    expect(result).toMatchObject({ ok: false });
    expect(result.ok === false && result.message).toMatch(/only the owner can erase an admin/);
  });

  it("refuses adding a group as its own member", async () => {
    mocks.resolveAccountDid.mockResolvedValueOnce(ORG);
    expect(await addMember(ORG, { target: ORG, role: "member" })).toMatchObject({ ok: false });
    expect(mocks.addGroupMember).not.toHaveBeenCalled();
  });
});

describe("setMembershipVisibility", () => {
  it("saves one of the three values and returns what CGS queued", async () => {
    mocks.setGroupSettings.mockResolvedValueOnce({
      membershipVisibility: "memberChoice",
      membershipAwards: { backfilled: 2, queued: 3 },
    });
    expect(await setMembershipVisibility(ORG, "memberChoice")).toEqual({
      ok: true,
      membershipVisibility: "memberChoice",
      membershipAwards: { backfilled: 2, queued: 3 },
    });
    expect(mocks.setGroupSettings).toHaveBeenCalledWith(FAKE_SESSION, ORG, "memberChoice");

    mocks.setGroupSettings.mockResolvedValueOnce({ membershipVisibility: "none" });
    expect(await setMembershipVisibility(ORG, "none")).toEqual({
      ok: true,
      membershipVisibility: "none",
    });
  });

  it("refuses anything else, and a bad group, before calling CGS", async () => {
    for (const value of ["", "Public", "everyone", 1, null]) {
      expect(await setMembershipVisibility(ORG, value as string)).toMatchObject({ ok: false });
    }
    expect(await setMembershipVisibility("not-a-did", "public")).toMatchObject({ ok: false });
    expect(mocks.setGroupSettings).not.toHaveBeenCalled();
  });

  it("asks for a session first", async () => {
    mocks.getOAuthSession.mockResolvedValueOnce(null);
    expect(await setMembershipVisibility(ORG, "public")).toMatchObject({ ok: false });
    expect(mocks.setGroupSettings).not.toHaveBeenCalled();
  });

  it("tells a member only admins may change it, and reports a lost answer as unknown", async () => {
    mocks.setGroupSettings.mockRejectedValueOnce(cgsError(403, "Forbidden"));
    expect(await setMembershipVisibility(ORG, "none")).toEqual({
      ok: false,
      message: "Only admins and the owner can change this setting.",
    });

    mocks.setGroupSettings.mockRejectedValueOnce(cgsError(502, "UpstreamFailure"));
    const unknown = await setMembershipVisibility(ORG, "public");
    expect(unknown.ok === false && unknown.message).toMatch(/couldn't confirm/i);
    expect(mocks.setGroupSettings).toHaveBeenCalledTimes(2); // never retried
  });

  it("reports a value CGS didn't confirm as unknown, and nothing it queued", async () => {
    mocks.setGroupSettings.mockResolvedValueOnce({
      membershipVisibility: "public",
      membershipAwards: { backfilled: 2, queued: 2 },
    });
    expect(await setMembershipVisibility(ORG, "memberChoice")).toEqual({
      ok: false,
      message: "We couldn't confirm the change. Reload to check.",
    });
    expect(mocks.setGroupSettings).toHaveBeenCalledTimes(1);
  });

  it("forgets the cached member list once saved, so their records are read again", async () => {
    mocks.setGroupSettings.mockResolvedValueOnce({ membershipVisibility: "public" });
    await setMembershipVisibility(ORG, "public");
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
  });
});
