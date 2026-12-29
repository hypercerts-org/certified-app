import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CreatedViaSigner } from "@/server/hypercerts/write/created-via";

const mocks = vi.hoisted(() => ({
  getCreatedViaSigner: vi.fn<() => Promise<CreatedViaSigner>>(),
  logError: vi.fn(),
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));
vi.mock("@/server/hypercerts/write/created-via", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/hypercerts/write/created-via")>();
  return {
    getCreatedViaDidDocument: actual.getCreatedViaDidDocument,
    INVALID_KEY_MESSAGE: actual.INVALID_KEY_MESSAGE,
    getCreatedViaSigner: mocks.getCreatedViaSigner,
  };
});

const { GET } = await import("./route");

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /.well-known/did.json", () => {
  it("returns 200 with the W3C DID and Multikey document and public cache header when ready", async () => {
    mocks.getCreatedViaSigner.mockResolvedValueOnce({
      status: "ready",
      did: "did:web:certified.app",
      keyId: "did:web:certified.app#created-via",
      publicKeyMultibase: "zQ3shTestKey",
      signer: { key: "did:web:certified.app#created-via", sign: async () => new Uint8Array(64) },
    });

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await res.json()).toEqual({
      "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
      id: "did:web:certified.app",
      verificationMethod: [
        {
          id: "did:web:certified.app#created-via",
          type: "Multikey",
          controller: "did:web:certified.app",
          publicKeyMultibase: "zQ3shTestKey",
        },
      ],
    });
  });

  it("returns uncached 404 when signing is disabled", async () => {
    mocks.getCreatedViaSigner.mockResolvedValueOnce({ status: "disabled", reason: "unset" });

    const res = await GET();
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("returns uncached 500 when the signing key is invalid", async () => {
    mocks.getCreatedViaSigner.mockResolvedValueOnce({ status: "invalid" });

    const res = await GET();
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });
});
