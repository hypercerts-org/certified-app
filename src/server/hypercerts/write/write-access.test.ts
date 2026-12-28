import type { OAuthSession } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn(),
  isMember: vi.fn(),
  canEdit: vi.fn(),
}));

vi.mock("@/server/auth/dal", () => ({ getOAuthSession: mocks.getOAuthSession }));
vi.mock("@/server/groups/cgs-members", () => ({
  isMember: mocks.isMember,
  canEdit: mocks.canEdit,
}));

import { authorizeWrite } from "./write-access";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SESSION = { did: USER } as unknown as OAuthSession;

describe("authorizeWrite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOAuthSession.mockResolvedValue(SESSION);
  });

  it("asks CGS nothing when signed out", async () => {
    mocks.getOAuthSession.mockResolvedValue(null);
    expect(await authorizeWrite(ORG, "member")).toEqual({
      ok: false,
      reason: "signed-out",
      asOrg: false,
    });
    expect(mocks.isMember).not.toHaveBeenCalled();
  });

  it("lets any member create in an organization, but only its admins and owners edit", async () => {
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
    expect(mocks.isMember).toHaveBeenCalledWith(SESSION, ORG);
    expect(mocks.canEdit).toHaveBeenCalledWith(SESSION, ORG);
  });

  it("knows a write to the user's own repository isn't an organization's", async () => {
    mocks.canEdit.mockResolvedValue(true);
    expect(await authorizeWrite(USER, "editor")).toEqual({
      ok: true,
      session: SESSION,
      asOrg: false,
    });
  });
});
