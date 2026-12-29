import { XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { FIXED_NOW_ISO } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSessionWithId: vi.fn(),
  startElevatedSession: vi.fn(),
  endElevatedSession: vi.fn(),
  callElevatedPds: vi.fn(),
  readPdsError: vi.fn(),
  importGroup: vi.fn(),
  clearCachedMemberships: vi.fn(),
  createOrganization: vi.fn(),
  getIndexedOrganizationCid: vi.fn(),
  getSdkContext: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSessionWithId: () => mocks.getOAuthSessionWithId(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/auth/elevated-session", () => ({
  startElevatedSession: (...args: unknown[]) => mocks.startElevatedSession(...args),
  endElevatedSession: (...args: unknown[]) => mocks.endElevatedSession(...args),
  callElevatedPds: (...args: unknown[]) => mocks.callElevatedPds(...args),
  readPdsError: (...args: unknown[]) => mocks.readPdsError(...args),
}));
vi.mock("@/server/groups/cgs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs")>()),
  importGroup: (...args: unknown[]) => mocks.importGroup(...args),
}));
vi.mock("@/server/groups/cgs-members", () => ({
  clearCachedMemberships: (...args: unknown[]) => mocks.clearCachedMemberships(...args),
}));
vi.mock("@hypercerts-org/sdk/organization", () => ({
  createOrganization: (...args: unknown[]) => mocks.createOrganization(...args),
}));
vi.mock("@/server/hypercerts/queries/actors", () => ({
  getIndexedOrganizationCid: (...args: unknown[]) => mocks.getIndexedOrganizationCid(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  getSdkContext: (...args: unknown[]) => mocks.getSdkContext(...args),
}));
vi.mock("@/server/telemetry/analytics", () => ({ trackServerEvent: vi.fn(async () => {}) }));
vi.mock("@/server/telemetry/log", () => ({ logError: () => {} }));

import { promotePersonalAccountToGroup } from "./group-import";

const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const SESSION = { did: ALICE } as unknown as OAuthSession;

function mintedPasswordResponse() {
  return {
    kind: "ok" as const,
    response: Response.json({
      name: "Certified Group Service (abcd)",
      password: "xxxx-xxxx-xxxx-xxxx",
      createdAt: FIXED_NOW_ISO,
    }),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSessionWithId.mockResolvedValue({ session: SESSION, sessionId: "session-hash-1" });
  mocks.startElevatedSession.mockResolvedValue({ status: "ok" });
  mocks.endElevatedSession.mockResolvedValue(undefined);
  mocks.readPdsError.mockResolvedValue("PDS error");
  mocks.clearCachedMemberships.mockResolvedValue(undefined);
  mocks.createOrganization.mockResolvedValue({});
  mocks.getIndexedOrganizationCid.mockResolvedValue("bafyorganization");
  mocks.getSdkContext.mockResolvedValue({});
});

describe("promotePersonalAccountToGroup", () => {
  it("refuses a missing password before reading the session", async () => {
    for (const input of [{ password: "" }, { password: 7 as unknown as string }, null as never]) {
      expect(await promotePersonalAccountToGroup(input)).toEqual({
        ok: false,
        message: "Enter your account password.",
      });
    }
    expect(mocks.getOAuthSessionWithId).not.toHaveBeenCalled();
  });

  it("asks for the second factor without minting an app password", async () => {
    mocks.startElevatedSession.mockResolvedValueOnce({ status: "twoFactorRequired" });

    expect(await promotePersonalAccountToGroup({ password: "my-password" })).toMatchObject({
      ok: true,
      status: "twoFactorRequired",
    });
    expect(mocks.callElevatedPds).not.toHaveBeenCalled();
    expect(mocks.importGroup).not.toHaveBeenCalled();
  });

  it("keeps the minted app password active on success and clears membership caches", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce(mintedPasswordResponse());
    mocks.importGroup.mockResolvedValueOnce({ groupDid: ALICE, handle: "alice.certified.one" });

    const res = await promotePersonalAccountToGroup({ password: "my-password" });

    expect(res).toEqual({
      ok: true,
      status: "ok",
      groupDid: ALICE,
      handle: "alice.certified.one",
    });
    expect(mocks.callElevatedPds).toHaveBeenCalledTimes(1);
    expect(mocks.callElevatedPds.mock.calls[0]?.[1]).toBe("com.atproto.server.createAppPassword");
    expect(mocks.importGroup).toHaveBeenCalledExactlyOnceWith(SESSION, {
      appPassword: "xxxx-xxxx-xxxx-xxxx",
      ownerDid: ALICE,
    });
    expect(mocks.endElevatedSession).toHaveBeenCalledTimes(1);
    expect(mocks.clearCachedMemberships).toHaveBeenCalledWith(ALICE);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${ALICE}`);
  });

  it("waits for the organization in the index before expiring the profile", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce(mintedPasswordResponse());
    mocks.importGroup.mockResolvedValueOnce({ groupDid: ALICE, handle: "alice.certified.one" });
    const expiredWhenChecked: number[] = [];
    mocks.getIndexedOrganizationCid.mockImplementation(async () => {
      expiredWhenChecked.push(mocks.updateTag.mock.calls.length);
      return expiredWhenChecked.length > 1 ? "bafyorganization" : null;
    });

    await promotePersonalAccountToGroup({ password: "my-password" });

    expect(expiredWhenChecked).toEqual([0, 0]);
    expect(mocks.updateTag).toHaveBeenCalledWith(`actor:${ALICE}`);
  });

  it("revokes the minted app password on a definite 4xx CGS refusal so no orphan stays behind", async () => {
    mocks.callElevatedPds
      .mockResolvedValueOnce(mintedPasswordResponse())
      .mockResolvedValueOnce({ kind: "ok", response: new Response(null, { status: 200 }) });
    mocks.importGroup.mockRejectedValueOnce(
      new XrpcResponseError({} as never, new Response(null, { status: 409 }), {
        encoding: "application/json",
        body: { error: "GroupAlreadyRegistered", message: "Already registered" },
      }),
    );

    const res = await promotePersonalAccountToGroup({ password: "my-password" });

    expect(res).toEqual({
      ok: false,
      message: "This account is already registered as a group.",
    });
    expect(mocks.callElevatedPds).toHaveBeenCalledTimes(2);
    expect(mocks.callElevatedPds).toHaveBeenLastCalledWith(
      { kind: "personal", callerDid: ALICE, sessionId: "session-hash-1" },
      "com.atproto.server.revokeAppPassword",
      { method: "POST", body: { name: "Certified Group Service (abcd)" } },
    );
    expect(mocks.endElevatedSession).toHaveBeenCalledTimes(1);
  });

  it("keeps the minted app password and clears memberships cache on a 5xx/unknown CGS error", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce(mintedPasswordResponse());
    mocks.importGroup.mockRejectedValueOnce(
      new XrpcResponseError({} as never, new Response(null, { status: 502 }), {
        encoding: "application/json",
        body: { error: "UpstreamFailure", message: "Gateway timeout" },
      }),
    );

    const res = await promotePersonalAccountToGroup({ password: "my-password" });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(/couldn't confirm/i);
    expect(mocks.callElevatedPds).toHaveBeenCalledTimes(1);
    expect(mocks.endElevatedSession).toHaveBeenCalledTimes(1);
    expect(mocks.clearCachedMemberships).toHaveBeenCalledWith(ALICE);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${ALICE}`);
  });
});
