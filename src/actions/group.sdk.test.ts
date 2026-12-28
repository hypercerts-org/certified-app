import { Client } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { createSDKContext } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  forgetMemberships: vi.fn(),
  forgetGroupMembers: vi.fn(),
  resolveAccountDid: vi.fn(),
  sdkContext: vi.fn(),
  updateTag: vi.fn(),
  logError: vi.fn(),
  trackServerEvent: vi.fn(),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", () => ({
  forgetMemberships: (...args: unknown[]) => mocks.forgetMemberships(...args),
  forgetGroupMembers: (...args: unknown[]) => mocks.forgetGroupMembers(...args),
  getGroupMembersFresh: vi.fn(async () => []),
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
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));
vi.mock("@/server/telemetry/analytics", () => ({
  trackServerEvent: (...args: unknown[]) => mocks.trackServerEvent(...args),
}));

const { addMember, removeMember, changeMemberRole } = await import("./group");

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const MEMBER = "did:plc:mem111111111111111111111";

const http = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
const serviceAuth = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const requests: Request[] = [];

const SESSION = {
  did: USER,
  fetchHandler: (path: string, init?: RequestInit) => serviceAuth(path, init),
} as unknown as OAuthSession;

function answerCgs(reply: (request: Request) => Response | Promise<Response>) {
  http.mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    return reply(request);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  requests.length = 0;
  serviceAuth.mockImplementation(async () => Response.json({ token: "service-token" }));
  mocks.getOAuthSession.mockResolvedValue(SESSION);
  mocks.forgetMemberships.mockResolvedValue(undefined);
  mocks.forgetGroupMembers.mockResolvedValue(undefined);
  mocks.resolveAccountDid.mockResolvedValue(MEMBER);
  const context = createSDKContext({
    client: new Client(SESSION),
    cgs: { url: "https://groups.certified.app", did: "did:web:groups.certified.app" },
    fetch: (input, init) => http(input, init),
  });
  mocks.sdkContext.mockResolvedValue(context);
});

describe("group member actions through the real SDK helpers", () => {
  it("changes a member role when CGS answers { memberDid, role } without updatedAt", async () => {
    answerCgs(() => Response.json({ memberDid: MEMBER, role: "admin" }));

    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
      ok: true,
    });

    const cgsRequest = requests[0];
    const cgsUrl = new URL(cgsRequest?.url ?? "");
    expect(cgsUrl.origin + cgsUrl.pathname).toBe(
      "https://groups.certified.app/xrpc/app.certified.group.role.set",
    );
    expect(cgsRequest?.method).toBe("POST");
    expect(cgsRequest?.headers.get("authorization")).toBe("Bearer service-token");
    const minted = new URL(serviceAuth.mock.calls[0]?.[0] ?? "", "https://pds.example");
    expect(minted.pathname).toBe("/xrpc/com.atproto.server.getServiceAuth");
    expect(minted.searchParams.get("aud")).toBe(
      "did:web:groups.certified.app#certified_group_service",
    );
    expect(minted.searchParams.get("lxm")).toBe("app.certified.group.role.set");

    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${MEMBER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
    expect(mocks.trackServerEvent).toHaveBeenCalledWith("Change member role", {
      props: { role: "admin" },
    });
  });

  it("adds a member through the real SDK helper and clears the membership caches", async () => {
    answerCgs(() =>
      Response.json({
        memberDid: MEMBER,
        role: "member",
        addedBy: USER,
        addedAt: "2026-12-23T00:00:00.000Z",
      }),
    );

    expect(await addMember(ORG, { target: "@alice.bsky.social", role: "member" })).toEqual({
      ok: true,
    });
    expect(mocks.resolveAccountDid).toHaveBeenCalledWith("@alice.bsky.social");
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(MEMBER);
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.updateTag).toHaveBeenCalledWith(`memberships:${MEMBER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
    expect(mocks.trackServerEvent).toHaveBeenCalledWith("Add member", {
      props: { role: "member" },
    });
  });

  it("maps real SDK refusals for removing a member and changing a role without clearing caches", async () => {
    answerCgs(() => Response.json({ error: "MemberNotFound" }, { status: 409 }));
    expect(await removeMember(ORG, MEMBER)).toEqual({
      ok: false,
      message: "That account is no longer a member.",
    });

    answerCgs(() => Response.json({ error: "CannotModifyOwner" }, { status: 409 }));
    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
      ok: false,
      message: "The owner's role can't be changed here.",
    });

    expect(mocks.forgetGroupMembers).not.toHaveBeenCalled();
    expect(mocks.updateTag).not.toHaveBeenCalled();
    expect(mocks.trackServerEvent).not.toHaveBeenCalled();
  });

  it("maps a CGS 500 on removal to an unknown outcome and clears the member cache", async () => {
    answerCgs(() => Response.json({ error: "InternalServerError" }, { status: 500 }));

    expect(await removeMember(ORG, MEMBER)).toEqual({
      ok: false,
      message: "We couldn't confirm whether the change succeeded. Reload to check.",
    });
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
    expect(mocks.trackServerEvent).not.toHaveBeenCalled();
  });

  it("treats a role response that doesn't match the request as an unknown outcome", async () => {
    answerCgs(() => Response.json({ memberDid: MEMBER, role: "member" }));

    expect(await changeMemberRole(ORG, { memberDid: MEMBER, role: "admin" })).toEqual({
      ok: false,
      message: "We couldn't confirm whether the change succeeded. Reload to check.",
    });
    expect(mocks.forgetGroupMembers).toHaveBeenCalledWith(ORG);
    expect(mocks.updateTag).toHaveBeenCalledWith(`group-members:${ORG}`);
    expect(mocks.trackServerEvent).not.toHaveBeenCalled();
  });
});
