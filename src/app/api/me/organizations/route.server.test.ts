import { beforeEach, describe, expect, it, vi } from "vitest";
import { SessionUnavailableError } from "@/server/auth/dal";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

const mocks = vi.hoisted(() => ({
  getMemberships: vi.fn(),
  getOrganizations: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("@/server/groups/memberships", () => ({ getMemberships: mocks.getMemberships }));
vi.mock("@/server/groups/organizations", () => ({ getOrganizations: mocks.getOrganizations }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /api/me/organizations", () => {
  it("returns 401 with private no-store when signed out or session expired", async () => {
    for (const state of [null, "expired"] as const) {
      mocks.getMemberships.mockResolvedValueOnce(state);

      const res = await GET();

      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
      expect(await res.json()).toEqual({ error: "SignedOut" });
    }
    expect(mocks.getOrganizations).not.toHaveBeenCalled();
  });

  it("returns 200 with private no-store and hydrated organizations for signed-in users", async () => {
    const memberships = [{ groupDid: "did:plc:org111111111111111111111", role: "admin" }];
    const organizations = [
      { did: "did:plc:org111111111111111111111", name: "Forest Lab", handle: "forest.test" },
    ];
    mocks.getMemberships.mockResolvedValueOnce(memberships);
    mocks.getOrganizations.mockResolvedValueOnce(organizations);

    const res = await GET();

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.getOrganizations).toHaveBeenCalledExactlyOnceWith(memberships);
    expect(await res.json()).toEqual({ organizations });
  });

  it("returns 503 with private no-store on unexpected or session-store failures", async () => {
    mocks.getMemberships.mockRejectedValueOnce(new Error("cgs down"));
    const cgsRes = await GET();
    expect(cgsRes.status).toBe(503);
    expect(cgsRes.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(await cgsRes.json()).toEqual({ error: "Unavailable" });
    expect(mocks.logError).toHaveBeenCalledTimes(1);

    mocks.logError.mockClear();
    mocks.getMemberships.mockResolvedValueOnce([]);
    mocks.getOrganizations.mockRejectedValueOnce(new Error("index down"));
    const indexRes = await GET();
    expect(indexRes.status).toBe(503);
    expect(indexRes.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.logError).toHaveBeenCalledTimes(1);

    // The session check has logged this one already.
    mocks.logError.mockClear();
    mocks.getMemberships.mockRejectedValueOnce(new SessionUnavailableError());
    const valkeyRes = await GET();
    expect(valkeyRes.status).toBe(503);
    expect(valkeyRes.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.logError).not.toHaveBeenCalled();
  });
});
