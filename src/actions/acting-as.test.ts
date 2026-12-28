import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getActingAs: vi.fn(),
  getUser: vi.fn(),
  setActingAs: vi.fn(),
  getMemberships: vi.fn(),
  logError: vi.fn(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/acting-as", () => ({ getActingAs: mocks.getActingAs }));
vi.mock("@/server/auth/dal", () => ({
  getUser: mocks.getUser,
  SessionUnavailableError: mocks.SessionUnavailableError,
}));
vi.mock("@/server/auth/session", () => ({ setActingAs: mocks.setActingAs }));
vi.mock("@/server/groups/memberships", () => ({ getMemberships: mocks.getMemberships }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { switchActingAs } = await import("./acting-as");

const USER = "did:plc:user11111111111111111111";
const ORG_A = "did:plc:org111111111111111111111";
const ORG_B = "did:plc:org222222222222222222222";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ did: USER });
  mocks.getActingAs.mockResolvedValue(null);
  mocks.getMemberships.mockResolvedValue([{ groupDid: ORG_A, role: "admin" }]);
  mocks.setActingAs.mockResolvedValue(undefined);
});

describe("switchActingAs", () => {
  it("rejects non-DID inputs before reading the session or memberships", async () => {
    for (const invalid of ["", "alice.certified.one", "not-a-did", "did:key:z6Mk123"]) {
      expect(await switchActingAs(invalid)).toEqual({ ok: false });
    }
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.getMemberships).not.toHaveBeenCalled();
    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });

  it("rejects signed-out callers without checking memberships or setting the cookie", async () => {
    mocks.getUser.mockResolvedValueOnce(null);

    expect(await switchActingAs(ORG_A)).toEqual({ ok: false });

    expect(mocks.getMemberships).not.toHaveBeenCalled();
    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });

  // Acting-as controls which workspace pages render; a caller must never be
  // able to point the cookie at an organization they do not belong to.
  it("refuses switching to a group the caller is not a member of", async () => {
    expect(await switchActingAs(ORG_B)).toEqual({ ok: false });
    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });

  it("refuses switching to a group when memberships are unavailable or expired", async () => {
    mocks.getMemberships.mockResolvedValueOnce(null);
    expect(await switchActingAs(ORG_A)).toEqual({ ok: false });

    mocks.getMemberships.mockResolvedValueOnce("expired");
    expect(await switchActingAs(ORG_A)).toEqual({ ok: false });

    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });

  it("switches to a verified group and returns the previous identity for undo", async () => {
    expect(await switchActingAs(ORG_A)).toEqual({ ok: true, previous: USER });
    expect(mocks.setActingAs).toHaveBeenCalledWith(ORG_A);

    mocks.getActingAs.mockResolvedValueOnce(ORG_A);
    mocks.getMemberships.mockResolvedValueOnce([
      { groupDid: ORG_A, role: "admin" },
      { groupDid: ORG_B, role: "member" },
    ]);
    expect(await switchActingAs(ORG_B)).toEqual({ ok: true, previous: ORG_A });
    expect(mocks.setActingAs).toHaveBeenLastCalledWith(ORG_B);
  });

  it("clears the acting-as override to null when switching back to the caller's own account", async () => {
    mocks.getActingAs.mockResolvedValueOnce(ORG_A);

    expect(await switchActingAs(USER)).toEqual({ ok: true, previous: ORG_A });

    expect(mocks.setActingAs).toHaveBeenCalledWith(null);
    expect(mocks.getMemberships).not.toHaveBeenCalled();
  });

  it("returns ok: false without duplicate error logs on SessionUnavailableError", async () => {
    mocks.getUser.mockRejectedValueOnce(new mocks.SessionUnavailableError("Valkey down"));

    expect(await switchActingAs(ORG_A)).toEqual({ ok: false });

    expect(mocks.setActingAs).not.toHaveBeenCalled();
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("logs unexpected errors and returns ok: false", async () => {
    mocks.setActingAs.mockRejectedValueOnce(new Error("cookie write failed"));

    expect(await switchActingAs(ORG_A)).toEqual({ ok: false });

    expect(mocks.logError).toHaveBeenCalledWith("[acting-as] switch failed", expect.any(Error));
  });
});
