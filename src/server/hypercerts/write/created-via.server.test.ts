import { Secp256k1Keypair, verifySignature } from "@atproto/crypto";
import { attestationCid, signRecord } from "@hypercerts-org/sdk/signature";
import { FIXED_NOW_ISO } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
}));

vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import { createSignerFromEnv, getCreatedViaDidDocument, INVALID_KEY_MESSAGE } from "./created-via";

const VALID_HEX = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const BASE_ENV = {
  CREATED_VIA_SIGNING_KEY: VALID_HEX,
  CREATED_VIA_DID: "did:web:certified.app",
  PUBLIC_URL: "https://certified.app",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createSignerFromEnv", () => {
  it("disables signing when any required env var is missing", async () => {
    expect(await createSignerFromEnv({ ...BASE_ENV, CREATED_VIA_SIGNING_KEY: "" })).toMatchObject({
      status: "disabled",
    });
    expect(await createSignerFromEnv({ ...BASE_ENV, CREATED_VIA_DID: undefined })).toMatchObject({
      status: "disabled",
    });
    expect(await createSignerFromEnv({ ...BASE_ENV, PUBLIC_URL: "  " })).toMatchObject({
      status: "disabled",
    });
  });

  it("disables signing for non-https, loopback, *.vercel.app, or mismatched DID", async () => {
    for (const env of [
      { ...BASE_ENV, PUBLIC_URL: "not-a-url" },
      { ...BASE_ENV, PUBLIC_URL: "http://certified.app" },
      {
        ...BASE_ENV,
        PUBLIC_URL: "https://localhost:3000",
        CREATED_VIA_DID: "did:web:localhost%3A3000",
      },
      { ...BASE_ENV, PUBLIC_URL: "https://127.0.0.1", CREATED_VIA_DID: "did:web:127.0.0.1" },
      {
        ...BASE_ENV,
        PUBLIC_URL: "https://certified-app-abc.vercel.app",
        CREATED_VIA_DID: "did:web:certified-app-abc.vercel.app",
      },
      { ...BASE_ENV, CREATED_VIA_DID: "did:web:staging.certified.app" },
    ]) {
      expect(await createSignerFromEnv(env)).toMatchObject({ status: "disabled" });
    }
  });

  it("returns invalid for malformed hex keys", async () => {
    expect(await createSignerFromEnv({ ...BASE_ENV, CREATED_VIA_SIGNING_KEY: "abcd" })).toEqual({
      status: "invalid",
    });
    expect(
      await createSignerFromEnv({
        ...BASE_ENV,
        CREATED_VIA_SIGNING_KEY: "z".repeat(64),
      }),
    ).toEqual({ status: "invalid" });
  });

  it("builds a #created-via signer whose Multikey signature verifies against the published DID document", async () => {
    const keypair = await Secp256k1Keypair.import(VALID_HEX);
    const loaded = await createSignerFromEnv({
      ...BASE_ENV,
      CREATED_VIA_SIGNING_KEY: `0x${VALID_HEX}`,
    });
    expect(loaded.status).toBe("ready");
    if (loaded.status !== "ready") return;

    const doc = getCreatedViaDidDocument(loaded);
    expect(doc).toEqual({
      "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
      id: "did:web:certified.app",
      verificationMethod: [
        {
          id: "did:web:certified.app#created-via",
          type: "Multikey",
          controller: "did:web:certified.app",
          publicKeyMultibase: keypair.did().slice("did:key:".length),
        },
      ],
    });

    const record = {
      $type: "app.certified.actor.profile",
      displayName: "Ada",
      createdAt: FIXED_NOW_ISO,
    };
    const repo = "did:plc:user11111111111111111111" as const;
    const signed = await signRecord(record, repo, loaded.signer);
    expect(signed.$type).toBe("app.certified.signature.defs#createdVia");
    expect(signed.key).toBe("did:web:certified.app#created-via");

    const { signature, ...unsignedEntry } = signed;
    const cid = await attestationCid({ ...record, signatures: [signed] }, unsignedEntry, repo);
    const didKey = `did:key:${doc.verificationMethod[0].publicKeyMultibase}`;
    expect(await verifySignature(didKey, cid.bytes, signature)).toBe(true);
  });
});

describe("getCreatedViaSigner", () => {
  it("loads a ready signer from process.env via vi.stubEnv", async () => {
    vi.stubEnv("CREATED_VIA_SIGNING_KEY", VALID_HEX);
    vi.stubEnv("CREATED_VIA_DID", "did:web:certified.app");
    vi.stubEnv("PUBLIC_URL", "https://certified.app");
    vi.resetModules();

    const fresh = await import("./created-via");
    const loaded = await fresh.getCreatedViaSigner();
    expect(loaded.status).toBe("ready");
    if (loaded.status !== "ready") return;
    expect(loaded.keyId).toBe("did:web:certified.app#created-via");
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("logs a fixed error message without echoing secret key material when the env key is invalid", async () => {
    const secretBadKey = "not-a-valid-secret-key-material";
    vi.stubEnv("CREATED_VIA_SIGNING_KEY", secretBadKey);
    vi.stubEnv("CREATED_VIA_DID", "did:web:certified.app");
    vi.stubEnv("PUBLIC_URL", "https://certified.app");
    vi.resetModules();

    const fresh = await import("./created-via");
    expect(await fresh.getCreatedViaSigner()).toEqual({ status: "invalid" });
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith(
      INVALID_KEY_MESSAGE,
      "check CREATED_VIA_SIGNING_KEY",
    );
    expect(JSON.stringify(mocks.logError.mock.calls)).not.toContain(secretBadKey);
  });
});
