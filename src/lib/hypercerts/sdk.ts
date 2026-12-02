// The Hypercerts SDK context and write helpers (activities, projects,
// organizations, follows, badges, likes, lists, blobs, locations). Takes the
// signed-in session as is; organizations' writes go through CGS.
import "server-only";

import { Client, type l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { createSDKContext, type SDKContext, type WriteOptions } from "@hypercerts-org/sdk";
import {
  PartialWriteError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
  WriteResultMismatchError,
} from "@hypercerts-org/sdk/social";
import { SessionUnavailableError } from "@/lib/auth/dal";
import { getOAuthClient } from "@/lib/auth/oauth-client";
import { CGS_DID, CGS_URL } from "@/lib/cgs";
import { WriteError } from "@/lib/hypercerts/writes";
import { logError } from "@/lib/log";

export async function sdkContext(session: OAuthSession): Promise<SDKContext> {
  const oauthClient = await getOAuthClient();
  return createSDKContext({
    client: new Client(session),
    didResolver: oauthClient.identityResolver,
    cgs: { url: CGS_URL.href, did: CGS_DID as l.DidString },
  });
}

/** Where a write as `actor` goes: the user's own repository, or (through CGS) an organization's. */
export function writeTo(session: OAuthSession, actor: string): WriteOptions | undefined {
  return actor === session.did ? undefined : { repo: actor as l.DidString };
}

/**
 * Why an SDK write failed. "unknown": it was sent but no answer came back, or
 * only some of its records were written (organizations' writes go one record
 * at a time), or the PDS returned a mismatched URI/CID after applying it;
 * reading is the only way to tell. Every other reason means nothing was written.
 */
export type WriteFailure = "forbidden" | "invalid" | "unknown" | "unavailable";

/**
 * Whether CGS refused the write because it touches a group's membership badge
 * records (403 ReservedRecord): only the group service writes those, as
 * members are added and removed.
 */
export const isReservedRecord = (err: unknown): boolean =>
  err instanceof WriteRejectedError && err.code === "ReservedRecord";

/** Sorts a failed SDK or writes.ts write; logs what isn't the user's to fix. */
export function writeFailure(err: unknown, what: string): WriteFailure {
  if (err instanceof WriteError) {
    if (err.reason === "unknown") logError(`[write] ${what} outcome unknown`, err);
    return err.reason === "conflict" ? "unavailable" : err.reason;
  }
  if (
    err instanceof WriteOutcomeUnknownError ||
    err instanceof PartialWriteError ||
    err instanceof WriteResultMismatchError
  ) {
    logError(`[write] ${what} outcome unknown`, err);
    return "unknown";
  }
  if (err instanceof WriteRejectedError) {
    if (err.status === 401 || err.status === 403) return "forbidden";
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
