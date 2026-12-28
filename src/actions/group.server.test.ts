import { XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  ServiceAuthError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
  WriteResultMismatchError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CgsAuthError } from "@/server/groups/cgs";

const mocks = vi.hoisted(() => ({
  StoreUnavailableError: class StoreUnavailableError extends Error {},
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
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
  uncountInWindow: vi.fn<(...args: unknown[]) => Promise<void>>(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/valkey", () => ({
  countInWindow: (...args: unknown[]) => mocks.countInWindow(...args),
  uncountInWindow: (...args: unknown[]) => mocks.uncountInWindow(...args),
  StoreUnavailableError: mocks.StoreUnavailableError,
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/auth/session", () => ({
  readActingAs: () => mocks.readActingAs(),
  setActingAs: (...args: unknown[]) => mocks.setActingAs(...args),
}));
vi.mock("@/server/groups/cgs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs")>()),
  registerGroup: (...args: unknown[]) => mocks.registerGroup(...args),
  destroyGroup: (...args: unknown[]) => mocks.destroyGroup(...args),
  acceptOwnershipTransfer: (...args: unknown[]) => mocks.acceptOwnershipTransfer(...args),
}));
vi.mock("@/server/groups/cgs-members", () => ({
  forgetMemberships: (...args: unknown[]) => mocks.forgetMemberships(...args),
  forgetGroupMembers: (...args: unknown[]) => mocks.forgetGroupMembers(...args),
  getGroupMembersFresh: (...args: unknown[]) => mocks.getGroupMembersFresh(...args),
}));
vi.mock("@hypercerts-org/sdk/group", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/group")>()),
  addGroupMember: (...args: unknown[]) => mocks.addGroupMember(...args),
  removeGroupMember: (...args: unknown[]) => mocks.removeGroupMember(...args),
  setGroupMemberRole: (...args: unknown[]) => mocks.setGroupMemberRole(...args),
}));
vi.mock("@hypercerts-org/sdk/organization", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/organization")>()),
  createOrganization: (...args: unknown[]) => mocks.createOrganization(...args),
}));
vi.mock("@hypercerts-org/sdk/social", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/social")>()),
  followAccount: (...args: unknown[]) => mocks.followAccount(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({ waitForIndex: vi.fn(async () => true) }));
vi.mock("@/server/hypercerts/queries", () => ({
  getActorCards: vi.fn(async () => []),
  getIndexedFollow: (...args: unknown[]) => mocks.getIndexedFollow(...args),
  getIndexedProfile: vi.fn(async () => null),
}));
vi.mock("@/server/telemetry/analytics", () => ({ trackServerEvent: vi.fn(async () => {}) }));
vi.mock("@/server/telemetry/log", () => ({ logError: () => {} }));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/resolve-target", () => ({
  resolveAccountDid: (...args: unknown[]) => mocks.resolveAccountDid(...args),
}));

import {
  acceptGroupOwnershipTransfer,
  addMember,
  changeMemberRole,
  createGroup,
  destroyGroupAccount,
  removeMember,
} from "./group";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const MEMBER = "did:plc:mem111111111111111111111";
const SESSION = { did: USER } as unknown as OAuthSession;
const VALID_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function cgsError(status: number, error: string): XrpcResponseError {
  return Object.defineProperties(Object.create(XrpcResponseError.prototype), {
    status: { value: status },
    error: { value: error },
    message: { value: `CGS answered ${status}` },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(SESSION);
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
  mocks.sdkContext.mockResolvedValue({});
  mocks.addGroupMember.mockResolvedValue({ memberDid: MEMBER, role: "admin" });
  mocks.removeGroupMember.mockResolvedValue(undefined);
  mocks.setGroupMemberRole.mockResolvedValue({ memberDid: MEMBER, role: "member" });
});

describe("createGroup", () => {
  it("strips the default PDS suffix, initializes org records, and auto-follows the group", async () => {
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
    expect(mocks.registerGroup).toHaveBeenCalledWith(SESSION, {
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
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${ORG}`);
  });

  it("still returns the one-time password without retrying when creator auto-follow fails", async () => {
    mocks.followAccount.mockRejectedValueOnce(new Error("missing follow scope"));

    const res = await createGroup({ handle: "forest-co", email: "team@forest.example" });

    expect(res).toEqual({
      ok: true,
      groupDid: ORG,
      handle: "forest-co.certified.one",
      accountPassword: "secret-one-time-password",
      href: `/${ORG}/workspace`,
      profileNote: undefined,
    });
    expect(mocks.followAccount).toHaveBeenCalledTimes(1);
    expect(mocks.updateTag).not.toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).not.toHaveBeenCalledWith(`follows:${ORG}`);
  });

  it("expires follow and feed tags when creator auto-follow fails with WriteOutcomeUnknownError", async () => {
    mocks.followAccount.mockRejectedValueOnce(new WriteOutcomeUnknownError("followAccount", []));

    const res = await createGroup({ handle: "forest-co", email: "team@forest.example" });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.accountPassword).toBe("secret-one-time-password");
    expect(mocks.followAccount).toHaveBeenCalledTimes(1);
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${ORG}`);
  });

  it("expires follow and feed tags when creator auto-follow fails with WriteResultMismatchError", async () => {
    mocks.followAccount.mockRejectedValueOnce(new WriteResultMismatchError("cid mismatch", [], []));

    const res = await createGroup({ handle: "forest-co", email: "team@forest.example" });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.accountPassword).toBe("secret-one-time-password");
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${ORG}`);
  });

  it("still returns the one-time password with a note when initial organization record fails", async () => {
    mocks.createOrganization.mockRejectedValueOnce(new Error("pds busy"));

    const res = await createGroup({ handle: "forest-co", email: "team@forest.example" });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.accountPassword).toBe("secret-one-time-password");
      expect(res.profileNote).toContain("edit it from the workspace");
    }
  });

  it("forwards website, urls, foundedDate, deduplicated organizationType, and validated images", async () => {
    const avatar = new Blob([VALID_PNG], { type: "image/png" });
    const banner = new Blob([VALID_PNG], { type: "image/png" });

    const res = await createGroup({
      handle: "forest-co",
      displayName: "Forest Collective",
      description: "Stewardship network",
      email: "team@forest.example",
      website: "https://forest.example",
      urls: [{ url: "https://forest.example/donate", label: "Donate" }],
      foundedDate: "2020-04-22",
      organizationType: ["nonprofit", "community", "nonprofit"],
      avatar,
      banner,
    });

    expect(res.ok).toBe(true);
    expect(mocks.createOrganization).toHaveBeenCalledWith(
      expect.anything(),
      {
        organization: {
          organizationType: ["nonprofit", "community"],
          foundedDate: "2020-04-22T00:00:00.000Z",
          urls: [{ url: "https://forest.example/donate", label: "Donate" }],
        },
        profileIfMissing: {
          displayName: "Forest Collective",
          description: "Stewardship network",
          website: "https://forest.example",
          avatar: expect.any(Blob),
          banner: expect.any(Blob),
        },
      },
      { repo: ORG },
    );
  });

  it("rejects non-string handle or email inputs with field-specific messages", async () => {
    expect(await createGroup({ handle: 1, email: "team@forest.example" } as never)).toEqual({
      ok: false,
      message: expect.stringMatching(/^Use \d+–\d+ lowercase letters/),
    });
    expect(await createGroup(null as never)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/^Use /),
    });
    expect(await createGroup({ handle: "good-org", email: ["a@b.example"] } as never)).toEqual({
      ok: false,
      message: "Enter a valid recovery email address.",
    });
  });

  it("rejects invalid fields and invalid image blobs before consuming rate limit or calling CGS", async () => {
    const badInputs = [
      { handle: "bad handle!", email: "team@forest.example" },
      { handle: "ab", email: "team@forest.example" },
      { handle: "bees-and-trees-uganda", email: "team@forest.example" },
      { handle: "good-org", email: "" },
      { handle: "good-org", email: "not-an-email" },
      { handle: "good-org", email: "team@forest.example", website: "javascript:alert(1)" },
      { handle: "good-org", email: "team@forest.example", displayName: "a".repeat(10_000) },
      {
        handle: "good-org",
        email: "team@forest.example",
        urls: Array.from({ length: 100 }, () => ({ url: "", label: "" })),
      },
      {
        handle: "good-org",
        email: "team@forest.example",
        avatar: new File(["not-a-png"], "avatar.png", { type: "image/png" }),
      },
    ];

    for (const input of badInputs) {
      expect(await createGroup(input)).toMatchObject({ ok: false });
    }
    expect(mocks.countInWindow).not.toHaveBeenCalled();
    expect(mocks.registerGroup).not.toHaveBeenCalled();
  });

  it("enforces the hourly group creation rate limit before calling CGS", async () => {
    mocks.countInWindow.mockResolvedValueOnce(6);

    const res = await createGroup({ handle: "forest-co", email: "team@forest.example" });

    expect(res).toEqual({
      ok: false,
      message: "You've created several organizations recently. Please try again later.",
    });
    expect(mocks.countInWindow).toHaveBeenCalledTimes(1);
    expect(mocks.registerGroup).not.toHaveBeenCalled();
  });

  it("fails closed without calling CGS when the rate-limit store is unavailable", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new mocks.StoreUnavailableError("Valkey down"));

    const res = await createGroup({ handle: "forest-co", email: "team@forest.example" });

    expect(res).toEqual({
      ok: false,
      message: "Couldn't create the organization right now. Please try again.",
    });
    expect(mocks.registerGroup).not.toHaveBeenCalled();
  });

  it("rolls back the rate-limit count on a definite 409 refusal", async () => {
    mocks.registerGroup.mockRejectedValueOnce(cgsError(409, "HandleNotAvailable"));

    const res = await createGroup({ handle: "forest-co", email: "team@forest.example" });

    expect(res).toEqual({
      ok: false,
      message: "That username is already taken. Try another.",
    });
    expect(mocks.uncountInWindow).toHaveBeenCalledTimes(1);
  });

  it("does not roll back the rate-limit count on a 503 unknown outcome or on success", async () => {
    const attempt = { handle: "forest-co", email: "team@forest.example" };
    mocks.registerGroup.mockRejectedValueOnce(cgsError(503, "Unavailable"));

    expect(await createGroup(attempt)).toMatchObject({ ok: false });
    expect(await createGroup(attempt)).toMatchObject({ ok: true });
    expect(mocks.uncountInWindow).not.toHaveBeenCalled();
  });

  it("clears the creator's memberships when registration has a 503 unknown outcome", async () => {
    mocks.registerGroup.mockRejectedValueOnce(cgsError(503, "Unavailable"));

    const res = await createGroup({ handle: "forest-co", email: "team@forest.example" });

    expect(res).toMatchObject({
      ok: false,
      message: expect.stringContaining("Reload"),
    });
    expect(mocks.forgetMemberships).toHaveBeenCalledExactlyOnceWith(USER);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${USER}`);
  });
});

describe("group member management", () => {
  it("adds a member and clears their membership and group caches", async () => {
    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "admin" })).toEqual({
      ok: true,
    });
    expect(mocks.addGroupMember).toHaveBeenCalledWith(expect.anything(), {
      repo: ORG,
      memberDid: MEMBER,
      role: "admin",
    });
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${MEMBER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
  });

  it("updates a member's role and clears caches", async () => {
    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "member" })).toEqual({
      ok: true,
    });
    expect(mocks.setGroupMemberRole).toHaveBeenCalledWith(expect.anything(), {
      repo: ORG,
      memberDid: MEMBER,
      role: "member",
    });
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
  });

  it("removes a member and clears caches", async () => {
    expect(await removeMember(ORG, MEMBER)).toEqual({ ok: true });
    expect(mocks.removeGroupMember).toHaveBeenCalledWith(expect.anything(), {
      repo: ORG,
      memberDid: MEMBER,
    });
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
  });

  it("refuses adding a group as its own member", async () => {
    mocks.resolveAccountDid.mockResolvedValueOnce(ORG);

    expect(await addMember(ORG, { target: ORG, role: "member" })).toMatchObject({ ok: false });
    expect(mocks.addGroupMember).not.toHaveBeenCalled();
  });

  it("maps CGS refusal error codes on removeMember without clearing caches", async () => {
    const cases: Array<[number, string, string]> = [
      [404, "MemberNotFound", "That account is no longer a member."],
      [409, "CannotRemoveOwner", "The group's owner can't be removed."],
      [403, "Forbidden", "Only admins and owners can remove members."],
    ];

    for (const [status, code, message] of cases) {
      mocks.removeGroupMember.mockRejectedValueOnce(
        new WriteRejectedError(code, [], { status, code }),
      );
      expect(await removeMember(ORG, MEMBER)).toEqual({ ok: false, message });
    }
    expect(mocks.forgetGroupMembers).not.toHaveBeenCalled();
    expect(mocks.forgetMemberships).not.toHaveBeenCalled();
  });

  it("maps CGS refusal error codes on changeMemberRole without clearing caches", async () => {
    const cases: Array<[number, string, string]> = [
      [409, "CannotModifyOwner", "The owner's role can't be changed here."],
      [403, "Forbidden", "Only the group's owner can change member roles."],
    ];

    for (const [status, code, message] of cases) {
      mocks.setGroupMemberRole.mockRejectedValueOnce(
        new WriteRejectedError(code, [], { status, code }),
      );
      expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
        ok: false,
        message,
      });
    }
    expect(mocks.forgetGroupMembers).not.toHaveBeenCalled();
    expect(mocks.forgetMemberships).not.toHaveBeenCalled();
  });

  it("maps CGS refusal error codes and 401 unauthorized on addMember without clearing caches", async () => {
    const cases: Array<[number, string, string]> = [
      [409, "MemberAlreadyExists", "That account is already a member of this organization."],
      [403, "Forbidden", "Only admins and owners can add members."],
      [401, "Unauthorized", "You don't have permission to do that for this group."],
    ];

    for (const [status, code, message] of cases) {
      mocks.addGroupMember.mockRejectedValueOnce(
        new WriteRejectedError(code, [], { status, code }),
      );
      expect(await addMember(ORG, { target: "@alice.bsky.social", role: "member" })).toEqual({
        ok: false,
        message,
      });
    }
    expect(mocks.forgetGroupMembers).not.toHaveBeenCalled();
    expect(mocks.forgetMemberships).not.toHaveBeenCalled();
  });

  it("treats ServiceAuthError as a definite failure without clearing caches", async () => {
    mocks.addGroupMember.mockRejectedValueOnce(
      new ServiceAuthError("missing rpc scope", "app.certified.group.member.add"),
    );
    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "member" })).toEqual({
      ok: false,
      message: "Couldn't add that member right now. Please try again.",
    });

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
    expect(mocks.forgetMemberships).not.toHaveBeenCalled();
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

  it("clears group and member caches when addMember fails with WriteOutcomeUnknownError", async () => {
    mocks.addGroupMember.mockRejectedValueOnce(
      new WriteOutcomeUnknownError("addGroupMember: no usable answer", []),
    );

    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "member" })).toEqual({
      ok: false,
      message: "We couldn't confirm whether the change succeeded. Reload to check.",
    });
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${MEMBER}`);
  });

  it("clears group and member caches when removeMember fails with WriteOutcomeUnknownError", async () => {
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
  });

  it("clears group and member caches when changeMemberRole fails with HTTP 503", async () => {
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
});

describe("group lifecycle unknown outcomes", () => {
  it("clears affected members' caches when destroyGroupAccount has a 503 unknown outcome", async () => {
    mocks.getGroupMembersFresh.mockResolvedValueOnce([
      { did: USER, role: "owner" },
      { did: MEMBER, role: "member" },
    ]);
    mocks.destroyGroup.mockRejectedValueOnce(cgsError(503, "Unavailable"));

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
  });

  it("clears affected members' caches when acceptGroupOwnershipTransfer has a 503 unknown outcome", async () => {
    mocks.getGroupMembersFresh.mockResolvedValueOnce([
      { did: MEMBER, role: "owner" },
      { did: USER, role: "admin" },
    ]);
    mocks.acceptOwnershipTransfer.mockRejectedValueOnce(cgsError(503, "Unavailable"));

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
