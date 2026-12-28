import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  getMemberships: vi.fn(),
  getOrganizations: vi.fn(),
  logError: vi.fn(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("@/server/auth/dal", () => ({
  SessionUnavailableError: mocks.SessionUnavailableError,
}));
vi.mock("@/server/groups/memberships", () => ({ getMemberships: mocks.getMemberships }));
vi.mock("@/server/groups/organizations", () => ({ getOrganizations: mocks.getOrganizations }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const MEMBERSHIPS = [{ groupDid: "did:plc:org111111111111111111111", role: "admin" }];
const ORGANIZATIONS = [
  {
    did: "did:plc:org111111111111111111111",
    handle: "acme.certified.one",
    displayName: "Acme Org",
    avatarUrl: null,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getMemberships.mockResolvedValue(MEMBERSHIPS);
  mocks.getOrganizations.mockResolvedValue(ORGANIZATIONS);
});

describe("GET /api/me/organizations", () => {
  // Per-viewer data and auth errors must never be cached by a CDN or shared proxy.
  it("returns 401 with private, no-store when signed out", async () => {
    mocks.getMemberships.mockResolvedValueOnce(null);

    const res = await GET();
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "SignedOut" });
    expect(mocks.getOrganizations).not.toHaveBeenCalled();
  });

  it("returns 401 with private, no-store when the session is expired", async () => {
    mocks.getMemberships.mockResolvedValueOnce("expired");

    const res = await GET();
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "SignedOut" });
    expect(mocks.getOrganizations).not.toHaveBeenCalled();
  });

  it("returns 503 with private, no-store and logs unexpected upstream failures", async () => {
    mocks.getOrganizations.mockRejectedValueOnce(new Error("index down"));

    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "Unavailable" });
    expect(mocks.logError).toHaveBeenCalledWith(
      "[cgs] organizations failed",
      expect.any(Error),
      undefined,
    );
  });

  it("returns 503 with private, no-store without double-logging SessionUnavailableError", async () => {
    mocks.getMemberships.mockRejectedValueOnce(new mocks.SessionUnavailableError("Valkey down"));

    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ error: "Unavailable" });
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("returns the viewer's organizations with private, no-store on the happy path", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ organizations: ORGANIZATIONS });
    expect(mocks.getOrganizations).toHaveBeenCalledWith(MEMBERSHIPS);
  });
});
