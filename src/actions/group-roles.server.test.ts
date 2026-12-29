// Changing a member's role through the real `@hypercerts-org/sdk/group`, with
// only the network faked: group.server.test.ts mocks those helpers.

import { Client } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { createSDKContext } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  clearCachedMemberships: vi.fn(),
  clearCachedGroupMembers: vi.fn(),
  getSdkContext: vi.fn(),
  updateTag: vi.fn(),
  cgs: vi.fn<(request: Request) => Promise<Response>>(),
  pds: vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", () => ({
  clearCachedMemberships: (...args: unknown[]) => mocks.clearCachedMemberships(...args),
  clearCachedGroupMembers: (...args: unknown[]) => mocks.clearCachedGroupMembers(...args),
  getGroupMembersFresh: vi.fn(async () => []),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  getSdkContext: (...args: unknown[]) => mocks.getSdkContext(...args),
}));
vi.mock("@/server/telemetry/analytics", () => ({ trackServerEvent: vi.fn(async () => {}) }));
vi.mock("@/server/telemetry/log", () => ({ logError: () => {} }));

import { changeMemberRole } from "./group";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const MEMBER = "did:plc:mem111111111111111111111";
const SESSION = {
  did: USER,
  fetchHandler: (path: string, init?: RequestInit) => mocks.pds(path, init),
} as unknown as OAuthSession;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(SESSION);
  mocks.clearCachedMemberships.mockResolvedValue(undefined);
  mocks.clearCachedGroupMembers.mockResolvedValue(undefined);
  mocks.pds.mockImplementation(async () => Response.json({ token: "service-token" }));
  mocks.getSdkContext.mockResolvedValue(
    createSDKContext({
      client: new Client(SESSION),
      cgs: { url: "https://groups.certified.app", did: "did:web:groups.certified.app" },
      fetch: (input, init) => mocks.cgs(new Request(input, init)),
    }),
  );
});

describe("changeMemberRole through the real SDK", () => {
  it("succeeds without updatedAt, with a service token minted for CGS and this method", async () => {
    mocks.cgs.mockResolvedValueOnce(Response.json({ memberDid: MEMBER, role: "admin" }));

    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({ ok: true });

    const minted = new URL(mocks.pds.mock.calls[0]?.[0] ?? "", "https://pds.example");
    expect(minted.pathname).toBe("/xrpc/com.atproto.server.getServiceAuth");
    expect(minted.searchParams.get("aud")).toBe(
      "did:web:groups.certified.app#certified_group_service",
    );
    expect(minted.searchParams.get("lxm")).toBe("app.certified.group.role.set");

    const request = mocks.cgs.mock.calls[0]?.[0];
    expect(request?.method).toBe("POST");
    expect(request?.url).toMatch(
      /^https:\/\/groups\.certified\.app\/xrpc\/app\.certified\.group\.role\.set/,
    );
    expect(request?.headers.get("authorization")).toBe("Bearer service-token");
  });

  it("counts an answer for another role as unknown, and clears the caches", async () => {
    mocks.cgs.mockResolvedValueOnce(Response.json({ memberDid: MEMBER, role: "member" }));

    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
      ok: false,
      message: "We couldn't confirm whether the change succeeded. Reload to check.",
    });
    expect(mocks.clearCachedMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.clearCachedGroupMembers).toHaveBeenCalledWith(ORG);
  });

  it("maps CGS's refusal code to its message, and keeps the caches", async () => {
    mocks.cgs.mockResolvedValueOnce(Response.json({ error: "CannotModifyOwner" }, { status: 409 }));

    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
      ok: false,
      message: "The owner's role can't be changed here.",
    });
    expect(mocks.clearCachedGroupMembers).not.toHaveBeenCalled();
  });
});
