import type { OAuthSession } from "@atproto/oauth-client-node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import { authorizeWrite, isPreviewLiveWriteBlocked } from "./write-access";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SESSION = { did: USER } as unknown as OAuthSession;

describe("authorizeWrite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOAuthSession.mockResolvedValue(SESSION);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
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

  it("blocks writes on Vercel preview deployments pointed at certified.one by default", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CERTIFIED_PDS_URL", "");
    vi.stubEnv("ALLOW_PREVIEW_LIVE_WRITES", "");

    expect(await authorizeWrite(ORG, "member")).toEqual({
      ok: false,
      reason: "forbidden",
      asOrg: false,
    });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.isMember).not.toHaveBeenCalled();
    expect(mocks.canEdit).not.toHaveBeenCalled();
  });

  it("allows preview writes to certified.one when ALLOW_PREVIEW_LIVE_WRITES=1 is set", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CERTIFIED_PDS_URL", "https://certified.one");
    vi.stubEnv("ALLOW_PREVIEW_LIVE_WRITES", "1");
    mocks.isMember.mockResolvedValue(true);

    expect(await authorizeWrite(ORG, "member")).toEqual({
      ok: true,
      session: SESSION,
      asOrg: true,
    });
    expect(mocks.isMember).toHaveBeenCalledWith(SESSION, ORG);
  });

  it("blocks preview writes when CGS_URL points at groups.certified.app even with a staging PDS", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CERTIFIED_PDS_URL", "https://pds.staging.certified.one");
    vi.stubEnv("CGS_URL", "");
    vi.stubEnv("ALLOW_PREVIEW_LIVE_WRITES", "");

    expect(isPreviewLiveWriteBlocked()).toBe(true);
    expect(await authorizeWrite(USER, "editor")).toEqual({
      ok: false,
      reason: "forbidden",
      asOrg: false,
    });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("fails closed on unparseable CERTIFIED_PDS_URL or CGS_URL in preview", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("ALLOW_PREVIEW_LIVE_WRITES", "");

    vi.stubEnv("CERTIFIED_PDS_URL", "not-a-url");
    vi.stubEnv("CGS_URL", "https://groups.staging.certified.app");
    expect(isPreviewLiveWriteBlocked()).toBe(true);

    vi.stubEnv("CERTIFIED_PDS_URL", "https://pds.staging.certified.one");
    vi.stubEnv("CGS_URL", "not-a-url");
    expect(isPreviewLiveWriteBlocked()).toBe(true);
  });

  it("allows preview writes when both CERTIFIED_PDS_URL and CGS_URL point at non-production hosts", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("CERTIFIED_PDS_URL", "https://pds.staging.certified.one");
    vi.stubEnv("CGS_URL", "https://groups.staging.certified.app");
    vi.stubEnv("ALLOW_PREVIEW_LIVE_WRITES", "");
    mocks.canEdit.mockResolvedValue(true);

    expect(isPreviewLiveWriteBlocked()).toBe(false);
    expect(await authorizeWrite(USER, "editor")).toEqual({
      ok: true,
      session: SESSION,
      asOrg: false,
    });
    expect(mocks.canEdit).toHaveBeenCalledWith(SESSION, USER);
  });

  it("does not restrict writes in production or local/dev environments", async () => {
    mocks.canEdit.mockResolvedValue(true);
    vi.stubEnv("CERTIFIED_PDS_URL", "https://certified.one");
    vi.stubEnv("ALLOW_PREVIEW_LIVE_WRITES", "");

    vi.stubEnv("VERCEL_ENV", "production");
    expect(await authorizeWrite(USER, "editor")).toEqual({
      ok: true,
      session: SESSION,
      asOrg: false,
    });

    vi.stubEnv("VERCEL_ENV", "");
    expect(await authorizeWrite(USER, "editor")).toEqual({
      ok: true,
      session: SESSION,
      asOrg: false,
    });
  });
});
