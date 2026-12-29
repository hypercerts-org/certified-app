import { XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  ServiceAuthError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CgsAuthError } from "@/server/groups/cgs";
import type { NewOrganization } from "./group";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  registerGroup: vi.fn(),
  destroyGroup: vi.fn(),
  acceptOwnershipTransfer: vi.fn(),
  readActingAs: vi.fn<() => Promise<string | null>>(),
  setActingAs: vi.fn(),
  forgetMemberships: vi.fn(),
  forgetGroupMembers: vi.fn(),
  getGroupMembersFresh: vi.fn(),
  sdkContext: vi.fn(),
  addGroupMember: vi.fn(),
  removeGroupMember: vi.fn(),
  setGroupMemberRole: vi.fn(),
  createOrganization: vi.fn(),
  followAccount: vi.fn(),
  getIndexedFollow: vi.fn(),
  resolveAccountDid: vi.fn(),
  updateTag: vi.fn(),
  logError: vi.fn(),
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
  uncountInWindow: vi.fn<(...args: unknown[]) => Promise<void>>(),
};

class MockStoreUnavailableError extends Error {}

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/valkey", () => ({
  countInWindow: (...args: unknown[]) => mocks.countInWindow(...args),
  uncountInWindow: (...args: unknown[]) => mocks.uncountInWindow(...args),
  StoreUnavailableError: MockStoreUnavailableError,
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/auth/session", () => ({
  readActingAs: () => mocks.readActingAs(),
  setActingAs: (...args: unknown[]) => mocks.setActingAs(...args),
}));
vi.mock("@/server/groups/cgs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/groups/cgs")>();
  return {
    ...actual,
    registerGroup: (...args: unknown[]) => mocks.registerGroup(...args),
    destroyGroup: (...args: unknown[]) => mocks.destroyGroup(...args),
    acceptOwnershipTransfer: (...args: unknown[]) => mocks.acceptOwnershipTransfer(...args),
  };
});
vi.mock("@/server/groups/cgs-members", () => ({
  forgetMemberships: (...args: unknown[]) => mocks.forgetMemberships(...args),
  forgetGroupMembers: (...args: unknown[]) => mocks.forgetGroupMembers(...args),
  getGroupMembersFresh: (...args: unknown[]) => mocks.getGroupMembersFresh(...args),
}));
vi.mock("@hypercerts-org/sdk/group", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/group")>();
  return {
    ...actual,
    addGroupMember: (...args: unknown[]) => mocks.addGroupMember(...args),
    removeGroupMember: (...args: unknown[]) => mocks.removeGroupMember(...args),
    setGroupMemberRole: (...args: unknown[]) => mocks.setGroupMemberRole(...args),
  };
});
vi.mock("@hypercerts-org/sdk/organization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/organization")>();
  return {
    ...actual,
    createOrganization: (...args: unknown[]) => mocks.createOrganization(...args),
  };
});
vi.mock("@hypercerts-org/sdk/social", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/social")>();
  return {
    ...actual,
    followAccount: (...args: unknown[]) => mocks.followAccount(...args),
  };
});
vi.mock("@/server/hypercerts/write/index-wait", () => ({ waitForIndex: vi.fn(async () => true) }));
vi.mock("@/server/hypercerts/queries", () => ({
  getActorCards: vi.fn(async () => []),
  getIndexedFollow: (...args: unknown[]) => mocks.getIndexedFollow(...args),
  getIndexedProfile: vi.fn(async () => null),
}));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/hypercerts/write/sdk")>();
  return {
    ...actual,
    sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
  };
});
vi.mock("@/server/hypercerts/write/resolve-target", () => ({
  resolveAccountDid: (...args: unknown[]) => mocks.resolveAccountDid(...args),
}));

const {
  createGroup,
  addMember,
  removeMember,
  changeMemberRole,
  acceptGroupOwnershipTransfer,
  destroyGroupAccount,
} = await import("./group");

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const MEMBER = "did:plc:mem111111111111111111111";
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;
const SDK_CONTEXT = { ctx: true };

/** A failed answer from CGS, as cgs.ts's own calls throw it. */
const cgsError = (status: number, error: string): XrpcResponseError =>
  Object.defineProperties(Object.create(XrpcResponseError.prototype), {
    status: { value: status },
    error: { value: error },
    message: { value: `CGS answered ${status}` },
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.countInWindow.mockResolvedValue(1);
  mocks.uncountInWindow.mockResolvedValue(undefined);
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
  mocks.followAccount.mockResolvedValue({
    uri: `at://${USER}/app.certified.graph.follow/3k2a`,
    cid: "bafyfollow",
  });
  mocks.getIndexedFollow.mockResolvedValue({
    uri: `at://${USER}/app.certified.graph.follow/3k2a`,
    cid: "bafyfollow",
  });
  mocks.resolveAccountDid.mockResolvedValue(MEMBER);
  mocks.getGroupMembersFresh.mockResolvedValue([]);
  mocks.readActingAs.mockResolvedValue(null);
  mocks.setActingAs.mockResolvedValue(undefined);
  mocks.destroyGroup.mockResolvedValue({ groupDid: ORG });
  mocks.acceptOwnershipTransfer.mockResolvedValue({ groupDid: ORG, previousOwner: MEMBER });
  mocks.sdkContext.mockResolvedValue(SDK_CONTEXT);
  mocks.addGroupMember.mockResolvedValue({ memberDid: MEMBER, role: "admin" });
  mocks.removeGroupMember.mockResolvedValue(undefined);
  mocks.setGroupMemberRole.mockResolvedValue({ memberDid: MEMBER, role: "member" });
});

describe("createGroup", () => {
  const organization = (overrides: Partial<NewOrganization> = {}): NewOrganization => ({
    handle: "forest-co",
    email: "team@forest.example",
    displayName: "",
    description: "",
    website: "",
    urls: [],
    foundedDate: "",
    organizationType: [],
    avatar: null,
    banner: null,
    ...overrides,
  });

  it("registers the username with CGS and initializes the organization via SDK", async () => {
    const res = await createGroup(
      organization({ displayName: "Forest Collective ", description: "Stewardship network" }),
    );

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
    expect(mocks.followAccount).toHaveBeenCalledTimes(1);
    expect(mocks.followAccount).toHaveBeenCalledWith(expect.anything(), { subject: { did: ORG } });
    // Reuses the same SDKContext across createOrganization and followAccount.
    expect(mocks.followAccount.mock.calls[0]?.[0]).toBe(
      mocks.createOrganization.mock.calls[0]?.[0],
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${ORG}`);
  });

  it("still returns the one-time password without retrying if creator auto-follow fails", async () => {
    mocks.followAccount.mockRejectedValueOnce(new Error("missing follow scope"));
    const res = await createGroup(organization());
    expect(res).toEqual({
      ok: true,
      groupDid: ORG,
      handle: "forest-co.certified.one",
      accountPassword: "secret-one-time-password",
      href: `/${ORG}/workspace`,
      profileNote: undefined,
    });
    expect(mocks.followAccount).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith(
      "[write] group creator follow failed",
      expect.any(Error),
    );
    expect(mocks.updateTag).not.toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).not.toHaveBeenCalledWith(`follows:${ORG}`);
  });

  it("expires follow and feed tags when creator auto-follow fails with an unknown outcome", async () => {
    mocks.followAccount.mockRejectedValueOnce(new WriteOutcomeUnknownError("followAccount", []));
    const res = await createGroup(organization());
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.accountPassword).toBe("secret-one-time-password");
    expect(mocks.followAccount).toHaveBeenCalledTimes(1);
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${ORG}`);
  });

  it("still returns the one-time password if initial organization record fails", async () => {
    mocks.createOrganization.mockRejectedValueOnce(new Error("pds busy"));
    const res = await createGroup(organization());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.accountPassword).toBe("secret-one-time-password");
      expect(res.profileNote).toContain("edit it from the workspace");
    }
  });

  it("passes website, foundedDate, organizationType, and images to createOrganization", async () => {
    const avatar = new Blob(["avatar"], { type: "image/png" });
    const banner = new Blob(["banner"], { type: "image/png" });

    const res = await createGroup(
      organization({
        website: "forest.example",
        urls: [
          { url: "https://forest.example/donate", label: "Donate" },
          { url: "https://forest.example/blog", label: "" },
        ],
        foundedDate: "2020-04-22",
        organizationType: ["nonprofit", "community"],
        avatar,
        banner,
      }),
    );

    expect(res.ok).toBe(true);
    expect(mocks.createOrganization).toHaveBeenCalledWith(
      expect.anything(),
      {
        organization: {
          organizationType: ["nonprofit", "community"],
          foundedDate: "2020-04-22T00:00:00.000Z",
          urls: [
            { url: "https://forest.example/donate", label: "Donate" },
            { url: "https://forest.example/blog" },
          ],
        },
        profileIfMissing: { website: "https://forest.example", avatar, banner },
      },
      { repo: ORG },
    );
  });

  it("refuses what the form wouldn't send before registering anything", async () => {
    for (const wrong of [
      { handle: "bad handle!" },
      { handle: "ab" },
      { handle: "bees-and-trees-uganda" },
      { handle: 1 as unknown as string },
      { email: "" },
      { email: "not-an-email" },
      { website: "javascript:alert(1)" },
      { urls: Array.from({ length: 11 }, () => ({ url: "https://a.example", label: "" })) },
      { foundedDate: "last spring" },
      { avatar: "avatar.png" as unknown as Blob },
    ]) {
      expect(await createGroup(organization(wrong))).toMatchObject({ ok: false });
    }
    expect(await createGroup(null as never)).toMatchObject({ ok: false });
    expect(mocks.registerGroup).not.toHaveBeenCalled();
    expect(mocks.countInWindow).not.toHaveBeenCalled();
  });

  it("rate-limits group creation per account per hour before calling CGS", async () => {
    mocks.countInWindow.mockResolvedValueOnce(6);

    const res = await createGroup(organization());

    expect(res).toEqual({
      ok: false,
      message: "You've created several organizations recently. Please try again later.",
    });
    expect(mocks.countInWindow).toHaveBeenCalledWith(`write:group-create:${USER}`, 3600);
    expect(mocks.registerGroup).not.toHaveBeenCalled();
  });

  it("fails closed without calling CGS when Valkey is unavailable for the group creation rate limit", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new MockStoreUnavailableError("Valkey down"));

    const res = await createGroup(organization());

    expect(res).toEqual({
      ok: false,
      message: "Couldn't create the organization right now. Please try again.",
    });
    expect(mocks.countInWindow).toHaveBeenCalledWith(`write:group-create:${USER}`, 3600);
    expect(mocks.registerGroup).not.toHaveBeenCalled();
  });

  // The form can't tell whether a username is taken before it's sent: tries that
  // created nothing must not lock anyone out of creating their first organization.
  it("counts only organizations that were, or may have been, created", async () => {
    const attempt = organization();

    expect(await createGroup({ ...attempt, email: "" })).toMatchObject({ ok: false });
    expect(mocks.countInWindow).not.toHaveBeenCalled();

    mocks.registerGroup.mockRejectedValueOnce(cgsError(409, "HandleNotAvailable"));
    expect(await createGroup(attempt)).toEqual({
      ok: false,
      message: "That username is already taken. Try another.",
    });
    expect(mocks.uncountInWindow).toHaveBeenCalledExactlyOnceWith(
      `write:group-create:${USER}`,
      3600,
    );

    mocks.uncountInWindow.mockClear();
    mocks.registerGroup.mockRejectedValueOnce(cgsError(503, "Unavailable"));
    expect(await createGroup(attempt)).toMatchObject({ ok: false });
    expect(await createGroup(attempt)).toMatchObject({ ok: true });
    expect(mocks.uncountInWindow).not.toHaveBeenCalled();
  });

  it("clears the creator's memberships when the outcome is unknown, so reloading shows the organization", async () => {
    mocks.registerGroup.mockRejectedValueOnce(cgsError(503, "Unavailable"));
    expect(await createGroup(organization())).toMatchObject({
      ok: false,
      message: expect.stringContaining("Reload"),
    });
    expect(mocks.forgetMemberships).toHaveBeenCalledExactlyOnceWith(USER);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${USER}`);
  });
});

describe("group member management", () => {
  it("adds, updates role, and removes a member while clearing their membership cache", async () => {
    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "admin" })).toEqual({
      ok: true,
    });
    expect(mocks.sdkContext).toHaveBeenCalledWith(FAKE_SESSION);
    expect(mocks.addGroupMember).toHaveBeenCalledWith(SDK_CONTEXT, {
      repo: ORG,
      memberDid: MEMBER,
      role: "admin",
    });
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);

    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "member" })).toEqual({
      ok: true,
    });
    expect(mocks.setGroupMemberRole).toHaveBeenCalledWith(SDK_CONTEXT, {
      repo: ORG,
      memberDid: MEMBER,
      role: "member",
    });

    expect(await removeMember(ORG, MEMBER)).toEqual({ ok: true });
    expect(mocks.removeGroupMember).toHaveBeenCalledWith(SDK_CONTEXT, {
      repo: ORG,
      memberDid: MEMBER,
    });
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
  });

  it("maps SDK refusals for removing a member and changing a role to their messages", async () => {
    mocks.removeGroupMember.mockRejectedValueOnce(
      new WriteRejectedError("missing member", [], { status: 404, code: "MemberNotFound" }),
    );
    expect(await removeMember(ORG, MEMBER)).toEqual({
      ok: false,
      message: "That account is no longer a member.",
    });

    mocks.removeGroupMember.mockRejectedValueOnce(
      new WriteRejectedError("owner", [], { status: 409, code: "CannotRemoveOwner" }),
    );
    expect(await removeMember(ORG, MEMBER)).toEqual({
      ok: false,
      message: "The group's owner can't be removed.",
    });

    mocks.removeGroupMember.mockRejectedValueOnce(
      new WriteRejectedError("forbidden", [], { status: 403, code: "Forbidden" }),
    );
    expect(await removeMember(ORG, MEMBER)).toEqual({
      ok: false,
      message: "Only admins and owners can remove members.",
    });

    mocks.setGroupMemberRole.mockRejectedValueOnce(
      new WriteRejectedError("owner role", [], { status: 409, code: "CannotModifyOwner" }),
    );
    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
      ok: false,
      message: "The owner's role can't be changed here.",
    });

    mocks.setGroupMemberRole.mockRejectedValueOnce(
      new WriteRejectedError("forbidden", [], { status: 403, code: "Forbidden" }),
    );
    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
      ok: false,
      message: "Only the group's owner can change member roles.",
    });
    expect(mocks.forgetGroupMembers).not.toHaveBeenCalled();
  });

  it("clears the cached member list when removing or changing a role has an unknown outcome", async () => {
    mocks.removeGroupMember.mockRejectedValueOnce(
      new WriteOutcomeUnknownError("removeGroupMember: no usable answer", []),
    );
    expect(await removeMember(ORG, MEMBER)).toEqual({
      ok: false,
      message: "We couldn't confirm whether the change succeeded. Reload to check.",
    });
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${MEMBER}`);

    mocks.forgetGroupMembers.mockClear();
    mocks.forgetMemberships.mockClear();
    mocks.updateTag.mockClear();
    mocks.setGroupMemberRole.mockRejectedValueOnce(
      new WriteRejectedError("CGS unavailable", [], { status: 503, code: "Unavailable" }),
    );
    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
      ok: false,
      message: "We couldn't confirm whether the change succeeded. Reload to check.",
    });
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${MEMBER}`);
  });

  it("falls back without clearing caches on ServiceAuthError for remove and role change", async () => {
    mocks.removeGroupMember.mockRejectedValueOnce(
      new ServiceAuthError("missing rpc scope", "app.certified.group.member.remove"),
    );
    expect(await removeMember(ORG, MEMBER)).toEqual({
      ok: false,
      message: "Couldn't remove that member right now. Please try again.",
    });

    mocks.setGroupMemberRole.mockRejectedValueOnce(
      new ServiceAuthError("missing rpc scope", "app.certified.group.role.set"),
    );
    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
      ok: false,
      message: "Couldn't update that role right now. Please try again.",
    });
    expect(mocks.forgetGroupMembers).not.toHaveBeenCalled();
  });

  it("maps SDK MemberAlreadyExists and Forbidden refusals to the add-member messages", async () => {
    mocks.addGroupMember.mockRejectedValueOnce(
      new WriteRejectedError("already a member", [], {
        status: 409,
        code: "MemberAlreadyExists",
      }),
    );
    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "member" })).toEqual({
      ok: false,
      message: "That account is already a member of this organization.",
    });

    mocks.addGroupMember.mockRejectedValueOnce(
      new WriteRejectedError("forbidden", [], { status: 403, code: "Forbidden" }),
    );
    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "member" })).toEqual({
      ok: false,
      message: "Only admins and owners can add members.",
    });
    expect(mocks.forgetGroupMembers).not.toHaveBeenCalled();
    expect(mocks.forgetMemberships).not.toHaveBeenCalled();
  });

  it("maps SDK 401/403 and ServiceAuthError failures without treating them as unknown outcomes", async () => {
    mocks.addGroupMember.mockRejectedValueOnce(
      new WriteRejectedError("unauthorized", [], { status: 401, code: "Unauthorized" }),
    );
    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "member" })).toEqual({
      ok: false,
      message: "You don't have permission to do that for this group.",
    });

    mocks.addGroupMember.mockRejectedValueOnce(
      new ServiceAuthError("missing rpc scope", "app.certified.group.member.add"),
    );
    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "member" })).toEqual({
      ok: false,
      message: "Couldn't add that member right now. Please try again.",
    });
    expect(mocks.forgetGroupMembers).not.toHaveBeenCalled();
  });

  it("clears the cached member list and tag when adding a member has an unknown outcome", async () => {
    mocks.addGroupMember.mockRejectedValueOnce(
      new WriteOutcomeUnknownError("addGroupMember: no usable answer", []),
    );
    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "member" })).toEqual({
      ok: false,
      message: "We couldn't confirm whether the change succeeded. Reload to check.",
    });
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
  });

  it("refuses adding a group as its own member", async () => {
    mocks.resolveAccountDid.mockResolvedValueOnce(ORG);
    expect(await addMember(ORG, { target: ORG, role: "member" })).toMatchObject({ ok: false });
    expect(mocks.addGroupMember).not.toHaveBeenCalled();
  });

  it("treats a 2-level wrapped CgsAuthError as a definite failure without clearing caches", async () => {
    mocks.removeGroupMember.mockRejectedValueOnce(
      new WriteOutcomeUnknownError("removeGroupMember", [], {
        cause: new Error("fetch failed", { cause: new CgsAuthError(new Error("bad iss")) }),
      }),
    );
    expect(await removeMember(ORG, MEMBER)).toEqual({
      ok: false,
      message: "Couldn't remove that member right now. Please try again.",
    });
    expect(mocks.forgetGroupMembers).not.toHaveBeenCalled();
    expect(mocks.forgetMemberships).not.toHaveBeenCalled();
  });

  it("clears affected member caches when destroyGroupAccount or acceptGroupOwnershipTransfer has an unknown outcome", async () => {
    const serverErr = cgsError(503, "Unavailable");

    mocks.getGroupMembersFresh.mockResolvedValueOnce([
      { did: USER, role: "owner" },
      { did: MEMBER, role: "member" },
    ]);
    mocks.destroyGroup.mockRejectedValueOnce(serverErr);
    expect(await destroyGroupAccount(ORG)).toEqual({
      ok: false,
      message: "We couldn't confirm whether the change succeeded. Reload to check.",
    });
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(USER);
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${MEMBER}`);

    mocks.forgetGroupMembers.mockClear();
    mocks.forgetMemberships.mockClear();
    mocks.updateTag.mockClear();

    mocks.getGroupMembersFresh.mockResolvedValueOnce([
      { did: MEMBER, role: "owner" },
      { did: USER, role: "admin" },
    ]);
    mocks.acceptOwnershipTransfer.mockRejectedValueOnce(serverErr);
    expect(await acceptGroupOwnershipTransfer(ORG)).toEqual({
      ok: false,
      message: "We couldn't confirm whether the change succeeded. Reload to check.",
    });
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(USER);
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${MEMBER}`);
  });
});
