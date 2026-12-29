import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthClient: vi.fn(),
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/auth/oauth-client", () => ({
  getOAuthClient: mocks.getOAuthClient,
}));

const { GET } = await import("./route");

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /.well-known/jwks.json", () => {
  it("returns 404 when the OAuth client is public (not private_key_jwt)", async () => {
    mocks.getOAuthClient.mockResolvedValueOnce({
      clientMetadata: { token_endpoint_auth_method: "none" },
      jwks: { keys: [] },
    });

    const res = await GET();
    expect(res.status).toBe(404);
  });

  it("returns the public JWKS with public cache headers for confidential clients", async () => {
    const jwks = {
      keys: [{ kty: "EC", crv: "P-256", kid: "key-1", x: "abc", y: "def" }],
    };
    mocks.getOAuthClient.mockResolvedValueOnce({
      clientMetadata: { token_endpoint_auth_method: "private_key_jwt" },
      jwks,
    });

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await res.json()).toEqual(jwks);
  });
});
