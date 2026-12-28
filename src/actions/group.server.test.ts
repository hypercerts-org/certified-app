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
  proposeOwnershipTransfer: vi.fn(),
  cancelOwnershipTransfer: vi.fn(),
  queryGroupAuditLog: vi.fn(),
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
  proposeOwnershipTransfer: (...args: unknown[]) => mocks.proposeOwnershipTransfer(...args),
  cancelOwnershipTransfer: (...args: unknown[]) => mocks.cancelOwnershipTransfer(...args),
  queryGroupAuditLog: (...args: unknown[]) => mocks.queryGroupAuditLog(...args),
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
  cancelGroupOwnershipTransfer,
  changeMemberRole,
  createGroup,
  destroyGroupAccount,
  getGroupAuditLog,
  type NewOrganization,
  proposeGroupOwnershipTransfer,
  removeMember,
} from "./group";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const MEMBER = "did:plc:mem111111111111111111111";
const SESSION = { did: USER } as unknown as OAuthSession;
const SDK_CONTEXT = { ctx: true };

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
  mocks.sdkContext.mockResolvedValue(SDK_CONTEXT);
  mocks.addGroupMember.mockResolvedValue({ memberDid: MEMBER, role: "admin" });
  mocks.removeGroupMember.mockResolvedValue(undefined);
  mocks.setGroupMemberRole.mockResolvedValue({ memberDid: MEMBER, role: "member" });
});

describe("createGroup", () => {
  it("registers the username, initializes org records, and auto-follows the group", async () => {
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
    expect(mocks.registerGroup).toHaveBeenCalledWith(SESSION, {
      handle: "forest-co",
      email: "team@forest.example",
    });
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(USER);
    expect(mocks.createOrganization).toHaveBeenCalledWith(
      SDK_CONTEXT,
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
    expect(mocks.followAccount).toHaveBeenCalledWith(SDK_CONTEXT, { subject: { did: ORG } });
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${ORG}`);
  });

  it("still returns the one-time password without retrying when creator auto-follow fails", async () => {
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
    expect(mocks.updateTag).not.toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).not.toHaveBeenCalledWith(`follows:${ORG}`);
  });

  it("expires follow and feed tags when creator auto-follow fails with WriteOutcomeUnknownError", async () => {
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

  it("expires follow and feed tags when creator auto-follow fails with WriteResultMismatchError", async () => {
    mocks.followAccount.mockRejectedValueOnce(new WriteResultMismatchError("cid mismatch", [], []));

    const res = await createGroup(organization());

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.accountPassword).toBe("secret-one-time-password");
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`follows:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${ORG}`);
  });

  it("still returns the one-time password with a note when initial organization record fails", async () => {
    mocks.createOrganization.mockRejectedValueOnce(new Error("pds busy"));

    const res = await createGroup(organization());

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.accountPassword).toBe("secret-one-time-password");
      expect(res.profileNote).toContain("edit it from the workspace");
    }
  });

  it("forwards website, urls, foundedDate, organizationType, and images, without empty labels", async () => {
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
      SDK_CONTEXT,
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

  // Registering can't be undone, so nothing wrong may get that far.
  it("refuses what the form wouldn't send before reading the session or registering", async () => {
    const wrongInputs: unknown[] = [
      null,
      organization({ handle: "bad handle!" }),
      organization({ handle: "ab" }),
      organization({ handle: "bees-and-trees-uganda" }),
      { ...organization(), handle: 1 },
      organization({ email: "" }),
      organization({ email: "not-an-email" }),
      { ...organization(), email: ["a@b.example"] },
      organization({ website: "javascript:alert(1)" }),
      organization({ urls: Array(11).fill({ url: "https://a.example", label: "" }) }),
      organization({ foundedDate: "last spring" }),
      { ...organization(), avatar: "avatar.png" },
    ];

    for (const input of wrongInputs) {
      expect(await createGroup(input as NewOrganization)).toEqual({
        ok: false,
        message: "Check the organization's details, then try again.",
      });
    }
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.countInWindow).not.toHaveBeenCalled();
    expect(mocks.registerGroup).not.toHaveBeenCalled();
  });

  it("allows five organizations an hour per user, and calls CGS for no more", async () => {
    mocks.countInWindow.mockResolvedValueOnce(5);
    expect(await createGroup(organization())).toMatchObject({ ok: true });
    mocks.registerGroup.mockClear();
    mocks.countInWindow.mockResolvedValueOnce(6);

    const res = await createGroup(organization());

    expect(res).toEqual({
      ok: false,
      message: "You've created several organizations recently. Please try again later.",
    });
    expect(mocks.countInWindow).toHaveBeenLastCalledWith(`write:group-create:${USER}`, 3600);
    expect(mocks.registerGroup).not.toHaveBeenCalled();
  });

  it("fails closed without calling CGS when the rate-limit store is unavailable", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new mocks.StoreUnavailableError("Valkey down"));

    const res = await createGroup(organization());

    expect(res).toEqual({
      ok: false,
      message: "Couldn't create the organization right now. Please try again.",
    });
    expect(mocks.registerGroup).not.toHaveBeenCalled();
  });

  it("rolls back the rate-limit count on a definite 409 refusal", async () => {
    mocks.registerGroup.mockRejectedValueOnce(cgsError(409, "HandleNotAvailable"));

    const res = await createGroup(organization());

    expect(res).toEqual({
      ok: false,
      message: "That username is already taken. Try another.",
    });
    expect(mocks.uncountInWindow).toHaveBeenCalledExactlyOnceWith(
      `write:group-create:${USER}`,
      3600,
    );
  });

  it("does not roll back the rate-limit count on a 503 unknown outcome or on success", async () => {
    const attempt = organization();
    mocks.registerGroup.mockRejectedValueOnce(cgsError(503, "Unavailable"));

    expect(await createGroup(attempt)).toMatchObject({ ok: false });
    expect(await createGroup(attempt)).toMatchObject({ ok: true });
    expect(mocks.uncountInWindow).not.toHaveBeenCalled();
  });

  it("clears the creator's memberships when registration has a 503 unknown outcome", async () => {
    mocks.registerGroup.mockRejectedValueOnce(cgsError(503, "Unavailable"));

    const res = await createGroup(organization());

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
    expect(mocks.addGroupMember).toHaveBeenCalledWith(SDK_CONTEXT, {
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
    expect(mocks.setGroupMemberRole).toHaveBeenCalledWith(SDK_CONTEXT, {
      repo: ORG,
      memberDid: MEMBER,
      role: "member",
    });
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
  });

  it("removes a member and clears caches", async () => {
    expect(await removeMember(ORG, MEMBER)).toEqual({ ok: true });
    expect(mocks.removeGroupMember).toHaveBeenCalledWith(SDK_CONTEXT, {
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

describe("group input", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["addMember, group", () => addMember("not-a-did", { target: "@alice", role: "member" })],
    ["addMember, role", () => addMember(ORG, { target: "@alice", role: "owner" as "admin" })],
    ["removeMember, member", () => removeMember(ORG, "not-a-did")],
    ["removeMember, group", () => removeMember("not-a-did", MEMBER)],
    [
      "changeMemberRole, role",
      () => changeMemberRole(ORG, { memberDid: MEMBER, role: "owner" as "admin" }),
    ],
    [
      "changeMemberRole, member",
      () => changeMemberRole(ORG, { memberDid: "alice.example", role: "admin" }),
    ],
    ["getGroupAuditLog", () => getGroupAuditLog("not-a-did")],
    ["proposeGroupOwnershipTransfer", () => proposeGroupOwnershipTransfer(ORG, "not-a-did")],
    ["acceptGroupOwnershipTransfer", () => acceptGroupOwnershipTransfer("not-a-did")],
    ["cancelGroupOwnershipTransfer", () => cancelGroupOwnershipTransfer("not-a-did")],
    ["destroyGroupAccount", () => destroyGroupAccount("not-a-did")],
  ])("%s: refuses malformed input before reading the session", async (_name, act) => {
    expect(await act()).toMatchObject({ ok: false });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("changes nothing for signed-out callers", async () => {
    mocks.getOAuthSession.mockResolvedValue(null);
    const ended = { ok: false, message: expect.stringContaining("Your session has ended") };

    expect(await createGroup(organization())).toEqual(ended);
    expect(await removeMember(ORG, MEMBER)).toEqual(ended);
    expect(await destroyGroupAccount(ORG)).toEqual(ended);
    expect(mocks.registerGroup).not.toHaveBeenCalled();
    expect(mocks.removeGroupMember).not.toHaveBeenCalled();
    expect(mocks.destroyGroup).not.toHaveBeenCalled();
  });
});

describe("destroyGroupAccount", () => {
  it("stops acting as the group and clears every former member's caches", async () => {
    mocks.getGroupMembersFresh.mockResolvedValueOnce([
      { did: USER, role: "owner" },
      { did: MEMBER, role: "member" },
    ]);
    mocks.readActingAs.mockResolvedValueOnce(ORG);

    expect(await destroyGroupAccount(ORG)).toEqual({ ok: true });

    expect(mocks.destroyGroup).toHaveBeenCalledExactlyOnceWith(SESSION, ORG);
    expect(mocks.setActingAs).toHaveBeenCalledExactlyOnceWith(null);
    expect(mocks.forgetGroupMembers).toHaveBeenCalledExactlyOnceWith(ORG);
    expect(mocks.forgetMemberships.mock.calls.flat()).toEqual([USER, MEMBER]);
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `memberships:${USER}`,
      `memberships:${MEMBER}`,
      `group-members:${ORG}`,
      `actor:${ORG}`,
    ]);
  });

  it("keeps acting as another organization", async () => {
    mocks.readActingAs.mockResolvedValueOnce("did:plc:other1111111111111111111");

    expect(await destroyGroupAccount(ORG)).toEqual({ ok: true });
    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });
});

describe("ownership transfer", () => {
  it("proposes the new owner to CGS and returns the pending transfer", async () => {
    const proposal = {
      groupDid: ORG,
      proposedOwner: MEMBER,
      proposedBy: USER,
      createdAt: "2026-06-15T12:00:00.000Z",
      expiresAt: "2026-06-22T12:00:00.000Z",
    };
    mocks.proposeOwnershipTransfer.mockResolvedValueOnce(proposal);

    expect(await proposeGroupOwnershipTransfer(ORG, MEMBER)).toEqual({
      ok: true,
      transfer: { ...proposal, pending: true },
    });
    expect(mocks.proposeOwnershipTransfer).toHaveBeenCalledExactlyOnceWith(SESSION, ORG, MEMBER);
  });

  it("cancels the group's pending transfer", async () => {
    expect(await cancelGroupOwnershipTransfer(ORG)).toEqual({ ok: true });
    expect(mocks.cancelOwnershipTransfer).toHaveBeenCalledExactlyOnceWith(SESSION, ORG);
  });

  // Both change role; the member list may be unreadable, so CGS's own answer counts.
  it("clears the caches of the new and the previous owner on accepting", async () => {
    mocks.getGroupMembersFresh.mockRejectedValueOnce(new Error("CGS down"));

    expect(await acceptGroupOwnershipTransfer(ORG)).toEqual({ ok: true });

    expect(mocks.acceptOwnershipTransfer).toHaveBeenCalledExactlyOnceWith(SESSION, ORG);
    expect(mocks.forgetGroupMembers).toHaveBeenCalledExactlyOnceWith(ORG);
    expect(mocks.forgetMemberships.mock.calls.flat()).toEqual([USER, MEMBER]);
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `memberships:${USER}`,
      `memberships:${MEMBER}`,
      `group-members:${ORG}`,
    ]);
  });
});

describe("getGroupAuditLog", () => {
  it("asks CGS for the page at the cursor and returns the next one", async () => {
    mocks.queryGroupAuditLog.mockResolvedValueOnce({ entries: [], cursor: "page-3" });

    expect(await getGroupAuditLog(ORG, "page-2")).toEqual({
      ok: true,
      entries: [],
      cursor: "page-3",
    });
    expect(mocks.queryGroupAuditLog).toHaveBeenCalledExactlyOnceWith(SESSION, ORG, {
      limit: 50,
      cursor: "page-2",
    });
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
