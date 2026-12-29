// The Hypercerts SDK context and write helpers (activities, projects,
// organizations, follows, badges, likes, lists, blobs, locations). Takes the
// signed-in session as is; organizations' writes go through CGS.
import "server-only";

import { Client, type l, XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  createSDKContext,
  PermissionError,
  RecordAlreadyExistsError,
  RecordResolutionError,
  type SDKContext,
  ServiceAuthError,
  SignatureError,
  type WriteOptions,
  WriteOutcomeUnknownError,
  WriteRejectedError,
  WriteResultMismatchError,
} from "@hypercerts-org/sdk";
import type { Did } from "@/lib/records/identifiers";
import { SessionUnavailableError } from "@/server/auth/dal";
import { getOAuthClient } from "@/server/auth/oauth-client";
import { fetchPublicUrl } from "@/server/external/identity";
import {
  assertServiceAuthToken,
  CGS_DID,
  CGS_URL,
  fetchCgs,
  hasCgsAuthError,
} from "@/server/groups/cgs";
import { getCreatedViaSigner } from "@/server/hypercerts/write/created-via";
import { fetchLatestCommit } from "@/server/hypercerts/write/latest-commit";
import { logError } from "@/server/telemetry/log";

const CGS_ALLOWED_AUD = [CGS_DID, `${CGS_DID}#certified_group_service`] as const;

function readBearerToken(input: RequestInfo | URL, init?: RequestInit): string | null {
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  );
  const auth = headers.get("authorization");
  if (!auth || !/^Bearer\s+/i.test(auth)) return null;
  return auth.replace(/^Bearer\s+/i, "").trim();
}

/**
 * The configured CGS origin is operator configuration (including loopback for
 * local/dev CGS), so requests to it go through `fetchCgs`, the same bounded
 * fetch as `cgs.ts`'s client, after checking that any Bearer service-auth JWT
 * was issued for `sessionDid` and the target CGS method. Every other host
 * keeps the SSRF-safe fetch.
 */
function createSdkFetch(sessionDid: Did): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" || input instanceof URL ? input : input.url;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return fetchPublicUrl(input, init);
    }
    if (url.origin !== CGS_URL.origin) return fetchPublicUrl(input, init);
    const token = readBearerToken(input, init);
    if (token !== null && url.pathname.startsWith("/xrpc/")) {
      const lxm = url.pathname.slice("/xrpc/".length);
      assertServiceAuthToken(token, { iss: sessionDid, aud: CGS_ALLOWED_AUD, lxm });
    }
    return fetchCgs(input, init);
  };
}

export async function getSdkContext(session: OAuthSession): Promise<SDKContext> {
  const [oauthClient, createdVia] = await Promise.all([getOAuthClient(), getCreatedViaSigner()]);
  return createSDKContext({
    client: new Client(session),
    didResolver: oauthClient.identityResolver,
    cgs: { url: CGS_URL.href, did: CGS_DID },
    fetch: createSdkFetch(session.did),
    ...(createdVia.status === "ready" ? { signer: createdVia.signer } : {}),
  });
}

/** Where a write as `actor` goes: the user's own repository, or (through CGS) an organization's. */
export function getWriteOptions(
  session: OAuthSession,
  actor: l.DidString,
): WriteOptions | undefined {
  return actor === session.did ? undefined : { repo: actor };
}

// upstream: sdk-swapcommit
/**
 * `getWriteOptions` for saving an edit form. An organization's edit that also creates a
 * record (`createsRecord`: a new location) is one CGS `applyWrites`, which checks no
 * record's CID: the SDK refuses a stale form, but a change landing between its
 * read and the write would be overwritten. So that write also requires the
 * repository's latest commit, read here, before the SDK reads the record. Any
 * member's write in between refuses it as a conflict; saving again works. Every
 * other edit checks the record's own CID, so other writes don't get in its way.
 * On the user's own repository the SDK reads the commit itself.
 */
export async function getEditOptions(
  session: OAuthSession,
  actor: l.DidString,
  { createsRecord }: { createsRecord: boolean },
): Promise<WriteOptions | undefined> {
  const target = getWriteOptions(session, actor);
  if (!target?.repo || !createsRecord) return target;
  return { ...target, swapCommit: await fetchLatestCommit(target.repo) };
}

/**
 * Why an SDK write failed. "unknown": it was sent but no answer came back, or
 * the PDS returned a mismatched URI/CID after applying it; reading is the only
 * way to tell. Every other reason means nothing was written.
 */
export type WriteFailure = "forbidden" | "invalid" | "unknown" | "unavailable";

/** True when a compare-and-swap check failed because the record changed concurrently. */
export function isConflict(err: unknown): boolean {
  return (
    err instanceof WriteRejectedError &&
    err.code === "InvalidSwap" &&
    !(err instanceof RecordAlreadyExistsError) &&
    !(err.cause instanceof WriteOutcomeUnknownError)
  );
}

/** True when the write failed because record `target` it refers to could not be found. */
export function isNotFound(err: unknown, target: string): boolean {
  return (
    err instanceof RecordResolutionError && err.reason === "not_found" && err.target === target
  );
}

/** Like `getWriteFailure`, but surfaces compare-and-swap conflicts separately as `"conflict"`. */
export function getEditFailure(err: unknown, what: string): WriteFailure | "conflict" {
  if (isConflict(err)) return "conflict";
  return getWriteFailure(err, what);
}

// upstream: sdk-structured-errors
/** Sorts a failed SDK write; logs what isn't the user's to fix. */
export function getWriteFailure(err: unknown, what: string): WriteFailure {
  if (hasCgsAuthError(err)) {
    logError(`[write] ${what} rejected invalid service-auth token`, err);
    return "forbidden";
  }
  if (
    err instanceof WriteOutcomeUnknownError ||
    err instanceof WriteResultMismatchError ||
    (err instanceof WriteRejectedError && err.cause instanceof WriteOutcomeUnknownError)
  ) {
    logError(`[write] ${what} outcome unknown`, err);
    return "unknown";
  }
  if (err instanceof SignatureError) {
    logError(`[write] ${what} signing failed`, err);
    return "unavailable";
  }
  if (err instanceof PermissionError) return "forbidden";
  if (err instanceof ServiceAuthError) {
    logError(`[write] ${what} service auth failed`, err);
    if (err.cause instanceof XrpcResponseError) {
      const { status, error, message } = err.cause;
      if (
        status === 401 ||
        status === 403 ||
        (status === 400 && /scope|auth|forbidden/i.test(`${error ?? ""} ${message}`))
      ) {
        return "forbidden";
      }
    }
    return "unavailable";
  }
  if (err instanceof RecordResolutionError) {
    if (err.reason === "unavailable") {
      logError(`[write] ${what} record resolution unavailable`, err);
      return "unavailable";
    }
    return "invalid";
  }
  if (err instanceof WriteRejectedError) {
    if (err.status === 401 || err.status === 403) return "forbidden";
    if (err instanceof RecordAlreadyExistsError) return "invalid";
    if (err.status === 408 || err.status === 429 || err.code === "InvalidSwap") {
      return "unavailable";
    }
    return "invalid";
  }
  if (err instanceof TypeError) return "invalid";
  // Errors can carry upstream requests and tokens: only logError strips them.
  if (!(err instanceof SessionUnavailableError)) logError(`[write] ${what} failed`, err);
  return "unavailable";
}
