import { afterEach, describe, expect, it, vi } from "vitest";
import type { CreatedViaSigner } from "@/server/hypercerts/write/created-via";

const getCreatedViaSigner = vi.fn<() => Promise<CreatedViaSigner>>();
const logError = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("@/server/telemetry/log", () => ({ logError: (...args: unknown[]) => logError(...args) }));
vi.mock("@/server/hypercerts/write/created-via", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/hypercerts/write/created-via")>();
  return {
    getCreatedViaDidDocument: actual.getCreatedViaDidDocument,
    INVALID_KEY_MESSAGE: actual.INVALID_KEY_MESSAGE,
    getCreatedViaSigner: () => getCreatedViaSigner(),
  };
});

const { GET } = await import("./route");

afterEach(() => {
  vi.restoreAllMocks();
  getCreatedViaSigner.mockReset();
  logError.mockReset();
});

describe("GET /.well-known/did.json", () => {
  it("returns 200 with the DID document and public cache header when ready", async () => {
    getCreatedViaSigner.mockResolvedValueOnce({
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

  it("returns uncached 404 when disabled and uncached 500 when invalid", async () => {
    getCreatedViaSigner.mockResolvedValueOnce({ status: "disabled", reason: "unset" });
    const notFound = await GET();
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get("cache-control")).toBe("no-store");

    getCreatedViaSigner.mockResolvedValueOnce({ status: "invalid" });
    const bad = await GET();
    expect(bad.status).toBe(500);
    expect(bad.headers.get("cache-control")).toBe("no-store");
    expect(logError).toHaveBeenCalledWith(
      "[created-via] invalid signing key",
      "check CREATED_VIA_SIGNING_KEY",
    );
  });
});
