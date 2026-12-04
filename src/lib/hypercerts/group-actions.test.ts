import type { OAuthSession } from "@atproto/oauth-client-node";
import { XrpcResponseError } from "@atproto/lex";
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
  updateGroupMember: vi.fn(),
  setMemberVisibility: vi.fn(),
  listGroupMembers: vi.fn(),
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
    updateGroupMember: (...args: unknown[]) => mocks.updateGroupMember(...args),
    setMemberVisibility: (...args: unknown[]) => mocks.setMemberVisibility(...args),
    listGroupMembers: (...args: unknown[]) => mocks.listGroupMembers(...args),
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

const {
  createGroup,
  addMember,
  removeMember,
  changeMemberRole,
  updateMemberPublicity,
  changeMemberVisibility,
} = await import("./group-actions");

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
  mocks.updateGroupMember.mockResolvedValue({});
  mocks.setMemberVisibility.mockResolvedValue(undefined);
  mocks.listGroupMembers.mockResolvedValue([]);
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
    expect(mocks.addGroupMember).toHaveBeenCalledWith(FAKE_SESSION, ORG, MEMBER, "admin", {
      public: undefined,
      note: undefined,
    });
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

  it("refuses adding a group as its own member", async () => {
    mocks.resolveAccountDid.mockResolvedValueOnce(ORG);
    expect(await addMember(ORG, { target: ORG, role: "member" })).toMatchObject({ ok: false });
    expect(mocks.addGroupMember).not.toHaveBeenCalled();
  });
});

describe("public membership", () => {
  const xrpcError = (status: number, error: string) =>
    new XrpcResponseError({} as never, new Response(null, { status }), {
      encoding: "application/json",
      body: { error, message: error },
    });

  it("adds a member with a trimmed role title and their publish choice", async () => {
    expect(
      await addMember(ORG, {
        target: "@alice.bsky.social",
        role: "member",
        note: "  Programme lead  ",
        public: false,
      }),
    ).toEqual({ ok: true });
    expect(mocks.addGroupMember).toHaveBeenCalledWith(FAKE_SESSION, ORG, MEMBER, "member", {
      public: false,
      note: "Programme lead",
    });
    // The member's organizations and the group's badges are read again.
    expect(mocks.updateTag).toHaveBeenCalledWith(`badges:${MEMBER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`badges:${ORG}`);
  });

  it("refuses a role title CGS wouldn't keep, without calling it", async () => {
    const result = await addMember(ORG, {
      target: "@alice.bsky.social",
      role: "member",
      note: "x".repeat(501),
    });
    expect(result).toMatchObject({ ok: false });
    expect(mocks.addGroupMember).not.toHaveBeenCalled();
    expect(
      await updateMemberPublicity(ORG, { memberDid: MEMBER, note: "x".repeat(501) }),
    ).toMatchObject({ ok: false });
    expect(mocks.updateGroupMember).not.toHaveBeenCalled();
  });

  it("says the member wasn't added when the membership record couldn't be written", async () => {
    mocks.addGroupMember.mockRejectedValueOnce(xrpcError(502, "UpstreamFailure"));
    const result = await addMember(ORG, { target: "@alice.bsky.social", role: "member" });
    expect(result).toEqual({
      ok: false,
      message: expect.stringContaining("Nothing changed"),
    });
    expect(mocks.forgetMemberships).not.toHaveBeenCalled();
  });

  it("removes a member erasing their history only when asked", async () => {
    expect(await removeMember(ORG, MEMBER, { eraseHistory: true })).toEqual({ ok: true });
    expect(mocks.removeGroupMember).toHaveBeenCalledWith(FAKE_SESSION, ORG, MEMBER, {
      eraseHistory: true,
    });
    // Anything but true keeps the history.
    await removeMember(ORG, MEMBER, { eraseHistory: "yes" as unknown as boolean });
    expect(mocks.removeGroupMember).toHaveBeenLastCalledWith(FAKE_SESSION, ORG, MEMBER, {
      eraseHistory: false,
    });
  });

  it("updates a member's role title, clearing it with an empty one", async () => {
    expect(await updateMemberPublicity(ORG, { memberDid: MEMBER, note: " Treasurer " })).toEqual({
      ok: true,
    });
    expect(mocks.updateGroupMember).toHaveBeenCalledWith(FAKE_SESSION, ORG, MEMBER, {
      public: undefined,
      note: "Treasurer",
    });
    await updateMemberPublicity(ORG, { memberDid: MEMBER, note: "", public: false });
    expect(mocks.updateGroupMember).toHaveBeenLastCalledWith(FAKE_SESSION, ORG, MEMBER, {
      public: false,
      note: "",
    });
    expect(mocks.updateTag).toHaveBeenCalledWith(`badges:${MEMBER}`);
  });

  it("refuses an invalid member or publish choice", async () => {
    expect(await updateMemberPublicity(ORG, { memberDid: "alice" })).toMatchObject({ ok: false });
    expect(
      await updateMemberPublicity(ORG, {
        memberDid: MEMBER,
        public: "no" as unknown as boolean,
      }),
    ).toMatchObject({ ok: false });
    expect(mocks.updateGroupMember).not.toHaveBeenCalled();
  });

  it("changes who the group lists and expires every member's organizations", async () => {
    mocks.listGroupMembers.mockResolvedValueOnce([
      { did: USER, role: "owner", addedAt: "2026-11-01T00:00:00.000Z", public: true },
      { did: MEMBER, role: "member", addedAt: "2026-11-02T00:00:00.000Z", public: true },
    ]);
    expect(await changeMemberVisibility(ORG, "private")).toEqual({ ok: true });
    expect(mocks.setMemberVisibility).toHaveBeenCalledWith(FAKE_SESSION, ORG, "private");
    expect(mocks.updateTag).toHaveBeenCalledWith(`badges:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`badges:${MEMBER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`badges:${ORG}`);
  });

  it("refuses an unknown visibility, and reports a partly published change", async () => {
    expect(await changeMemberVisibility(ORG, "friends" as unknown as "public")).toMatchObject({
      ok: false,
    });
    expect(mocks.setMemberVisibility).not.toHaveBeenCalled();

    mocks.setMemberVisibility.mockRejectedValueOnce(xrpcError(502, "UpstreamFailure"));
    expect(await changeMemberVisibility(ORG, "public")).toEqual({
      ok: false,
      message: expect.stringContaining("Save again"),
    });
  });
});
