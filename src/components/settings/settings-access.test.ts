import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  unstable_rethrow: () => {},
}));

const mocks = {
  getUser: vi.fn<() => Promise<{ did: string } | null>>(),
  getDid: vi.fn<(handle: string) => Promise<string | null>>(),
};

vi.mock("@/server/auth/dal", () => ({
  getUser: () => mocks.getUser(),
  SessionUnavailableError: class extends Error {},
}));
vi.mock("@/server/external/identity", () => ({
  getDid: (handle: string) => mocks.getDid(handle),
}));

const { resolveGroupParam } = await import("./settings-access");

const GROUP = "did:plc:org111111111111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ did: "did:plc:user11111111111111111111" });
  mocks.getDid.mockResolvedValue(GROUP);
});

// Resolving a handle reaches DNS, the handle's own domain and a DID directory,
// and failures aren't cached, so a URL anyone can type must not trigger it.
describe("resolveGroupParam", () => {
  it("sends a signed-out visitor to sign-in before looking the handle up", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    await expect(resolveGroupParam("acme.example.com", "/appearance")).rejects.toThrow(
      `redirect /sign-in?returnTo=${encodeURIComponent("/acme.example.com/settings/appearance")}`,
    );
    expect(mocks.getDid).not.toHaveBeenCalled();
  });

  it("answers 404 for an address that is neither a DID nor a handle, without a lookup", async () => {
    await expect(resolveGroupParam("not a handle")).rejects.toThrow("notFound");
    expect(mocks.getDid).not.toHaveBeenCalled();
  });

  it("resolves a handle for a signed-in visitor", async () => {
    await expect(resolveGroupParam("acme.example.com")).resolves.toBe(GROUP);
    expect(mocks.getDid).toHaveBeenCalledWith("acme.example.com");
  });
});
