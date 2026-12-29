import type { OAuthSession } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn(),
  isMember: vi.fn(),
  canEdit: vi.fn(),
}));

vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
}));
vi.mock("@/server/groups/cgs-members", () => ({
  isMember: (...args: unknown[]) => mocks.isMember(...args),
  canEdit: (...args: unknown[]) => mocks.canEdit(...args),
}));

import { authorizeWrite } from "./write-access";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SESSION = { did: USER } as unknown as OAuthSession;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(SESSION);
});

describe("authorizeWrite", () => {
  it("returns signed-out without querying CGS when there is no session", async () => {
    mocks.getOAuthSession.mockResolvedValue(null);

    expect(await authorizeWrite(ORG, "member")).toEqual({
      ok: false,
      reason: "signed-out",
      asOrg: false,
    });
    expect(mocks.isMember).not.toHaveBeenCalled();
    expect(mocks.canEdit).not.toHaveBeenCalled();
  });

  it("checks live membership for member gate and admin/owner rights for editor gate on organizations", async () => {
    mocks.isMember.mockResolvedValue(true);
    mocks.canEdit.mockResolvedValue(false);

    expect(await authorizeWrite(ORG, "member")).toEqual({
      ok: true,
      session: SESSION,
      asOrg: true,
    });
    expect(await authorizeWrite(ORG, "editor")).toEqual({
      ok: false,
      reason: "forbidden",
      asOrg: true,
    });

    expect(mocks.isMember).toHaveBeenCalledTimes(1);
    expect(mocks.isMember).toHaveBeenCalledWith(SESSION, ORG);
    expect(mocks.canEdit).toHaveBeenCalledTimes(1);
    expect(mocks.canEdit).toHaveBeenCalledWith(SESSION, ORG);
  });

  it("marks writes to the signed-in user's own repository with asOrg false", async () => {
    mocks.isMember.mockResolvedValue(true);
    mocks.canEdit.mockResolvedValue(true);

    expect(await authorizeWrite(USER, "member")).toEqual({
      ok: true,
      session: SESSION,
      asOrg: false,
    });
    expect(await authorizeWrite(USER, "editor")).toEqual({
      ok: true,
      session: SESSION,
      asOrg: false,
    });
  });
});
