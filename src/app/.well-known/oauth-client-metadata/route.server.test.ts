import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthMode: vi.fn(),
  getOAuthClient: vi.fn(),
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/auth/config", () => ({
  HANDLE_LOGIN_PATH: "/oauth/handle-login",
  getOAuthMode: mocks.getOAuthMode,
}));
vi.mock("@/server/auth/oauth-client", () => ({
  getOAuthClient: mocks.getOAuthClient,
}));

const { GET } = await import("./route");

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /.well-known/oauth-client-metadata", () => {
  it("returns 404 in loopback mode without building an OAuth client", async () => {
    mocks.getOAuthMode.mockReturnValueOnce({ kind: "loopback" });

    const res = await GET();
    expect(res.status).toBe(404);
    expect(mocks.getOAuthClient).not.toHaveBeenCalled();
  });

  it("returns OAuth client metadata with ePDS extensions and public cache headers in web mode", async () => {
    mocks.getOAuthMode.mockReturnValueOnce({
      kind: "web",
      publicUrl: "https://certified.app",
    });
    mocks.getOAuthClient.mockResolvedValueOnce({
      clientMetadata: {
        client_id: "https://certified.app/.well-known/oauth-client-metadata",
        client_name: "Certified",
        redirect_uris: ["https://certified.app/oauth/callback"],
      },
    });

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await res.json()).toEqual({
      client_id: "https://certified.app/.well-known/oauth-client-metadata",
      client_name: "Certified",
      redirect_uris: ["https://certified.app/oauth/callback"],
      epds_handle_login_url: "https://certified.app/oauth/handle-login",
      epds_social_providers: ["google"],
    });
  });
});
