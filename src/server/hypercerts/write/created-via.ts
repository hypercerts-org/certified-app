// Application-level `#createdVia` record signing (`app.certified.signature.defs#createdVia`).
//
// Reads a single long-lived secp256k1 private key from `CREATED_VIA_SIGNING_KEY`
// and exposes its matching `did:web` verification method (`<did>#created-via`)
// for both `createSDKContext` (via `signerFromKeypair`) and `/.well-known/did.json`.
// Preserves v1's env contract and `#created-via` fragment so existing signed
// records keep verifying.
import "server-only";

import { type Signer, signerFromKeypair } from "@hypercerts-org/sdk/signature";
import type { Did } from "@/lib/records/identifiers";
import { logError } from "@/server/telemetry/log";

const CREATED_VIA_KEY_FRAGMENT = "created-via";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    LOOPBACK_HOSTS.has(lower) || lower.endsWith(".localhost") || /^127\.\d+\.\d+\.\d+$/.test(lower)
  );
}

export type CreatedViaSigner =
  | {
      status: "ready";
      did: Did;
      /** Full verification method reference: `<did>#created-via`. */
      keyId: string;
      publicKeyMultibase: string;
      signer: Signer;
    }
  | { status: "disabled"; reason: string }
  | { status: "invalid" };

export interface CreatedViaEnv {
  CREATED_VIA_SIGNING_KEY?: string;
  CREATED_VIA_DID?: string;
  PUBLIC_URL?: string;
}

/** Fixed string — key-import errors could echo key material. */
export const INVALID_KEY_MESSAGE = "[created-via] invalid signing key";

/**
 * Builds the `#createdVia` signer from env. Enabled only when the key, an
 * explicit `CREATED_VIA_DID`, and an explicit public https `PUBLIC_URL` are all
 * set and the DID equals `did:web:<PUBLIC_URL host>`. Loopback and
 * `*.vercel.app` hosts never sign, so preview deploys and local dev cannot sign
 * live records under unresolvable DIDs.
 */
export async function createSignerFromEnv(env: CreatedViaEnv): Promise<CreatedViaSigner> {
  const key = env.CREATED_VIA_SIGNING_KEY?.trim();
  const configuredDid = env.CREATED_VIA_DID?.trim();
  const publicUrl = env.PUBLIC_URL?.trim();
  if (!key) return { status: "disabled", reason: "CREATED_VIA_SIGNING_KEY not set" };
  if (!configuredDid) return { status: "disabled", reason: "CREATED_VIA_DID not set" };
  if (!publicUrl) return { status: "disabled", reason: "PUBLIC_URL not set" };

  let url: URL;
  try {
    url = new URL(publicUrl);
  } catch {
    return { status: "disabled", reason: "PUBLIC_URL is not a URL" };
  }
  if (url.protocol !== "https:" || isLoopbackHost(url.hostname)) {
    return { status: "disabled", reason: "PUBLIC_URL is not a public https host" };
  }
  if (url.hostname.toLowerCase().endsWith(".vercel.app")) {
    return { status: "disabled", reason: "PUBLIC_URL is a *.vercel.app host" };
  }
  const did: Did = `did:web:${url.host.replaceAll(":", "%3A")}`;
  if (configuredDid !== did) {
    return { status: "disabled", reason: "CREATED_VIA_DID does not match PUBLIC_URL" };
  }

  const hex = key.replace(/^0x/i, "");
  if (!/^[0-9a-f]{64}$/i.test(hex)) return { status: "invalid" };
  try {
    const { Secp256k1Keypair } = await import("@atproto/crypto");
    const keypair = await Secp256k1Keypair.import(hex);
    const keyId = `${did}#${CREATED_VIA_KEY_FRAGMENT}`;
    const publicKeyMultibase = keypair.did().slice("did:key:".length);
    return {
      status: "ready",
      did,
      keyId,
      publicKeyMultibase,
      signer: signerFromKeypair(keypair, keyId),
    };
  } catch {
    // Never log the caught error: it could echo key material.
    return { status: "invalid" };
  }
}

let signerPromise: Promise<CreatedViaSigner> | undefined;

/** Process-wide signer, loaded once per instance from `process.env`. */
export function getCreatedViaSigner(): Promise<CreatedViaSigner> {
  if (!signerPromise) {
    signerPromise = createSignerFromEnv({
      CREATED_VIA_SIGNING_KEY: process.env.CREATED_VIA_SIGNING_KEY,
      CREATED_VIA_DID: process.env.CREATED_VIA_DID,
      PUBLIC_URL: process.env.PUBLIC_URL,
    }).then((result) => {
      if (result.status === "invalid") {
        logError(INVALID_KEY_MESSAGE, "check CREATED_VIA_SIGNING_KEY");
      }
      return result;
    });
  }
  return signerPromise;
}

/** The `/.well-known/did.json` document for a ready signer. */
export function getCreatedViaDidDocument(signer: Extract<CreatedViaSigner, { status: "ready" }>) {
  return {
    "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
    id: signer.did,
    verificationMethod: [
      {
        id: signer.keyId,
        type: "Multikey",
        controller: signer.did,
        publicKeyMultibase: signer.publicKeyMultibase,
      },
    ],
  };
}
