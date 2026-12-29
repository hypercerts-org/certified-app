// What a failed Certified Group Service call tells the user, for both the
// hand-rolled CGS client (`cgs.ts`) and the SDK's group helpers (beta.1).
import "server-only";

import { XrpcError, XrpcResponseError } from "@atproto/lex";
import {
  ServiceAuthError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
} from "@hypercerts-org/sdk";
import { SessionUnavailableError } from "@/server/auth/dal";
import { hasCgsAuthError } from "@/server/groups/cgs";
import { logError } from "@/server/telemetry/log";

const PERMISSION_MESSAGE = "You don't have permission to do that for this group.";
const UNKNOWN_MESSAGE = "We couldn't confirm whether the change succeeded. Reload to check.";

/** Whether a failed CGS call may have been applied (5xx, transport or unknown outcome). */
export function isUnknownCgsOutcome(err: unknown): boolean {
  if (hasCgsAuthError(err)) return false;
  if (err instanceof WriteOutcomeUnknownError) return true;
  if (err instanceof WriteRejectedError) {
    return err.status >= 500 || err.cause instanceof WriteOutcomeUnknownError;
  }
  if (err instanceof XrpcResponseError) return err.status >= 500;
  return err instanceof XrpcError;
}

/** Maps a CGS XRPC/auth/SDK failure to a user-facing message, preserving unknown-outcome wording on 5xx/network errors. */
export function getCgsErrorMessage(
  err: unknown,
  fallback: string,
  specific?: Record<string, string>,
  unknownMessage = UNKNOWN_MESSAGE,
): string {
  if (hasCgsAuthError(err)) return fallback;
  if (err instanceof WriteRejectedError) {
    if (err.code && specific && Object.hasOwn(specific, err.code)) {
      return specific[err.code];
    }
    if (err.status === 401 || err.status === 403) {
      return PERMISSION_MESSAGE;
    }
    if (err.status >= 500 || err.cause instanceof WriteOutcomeUnknownError) {
      logError(`[groups] ${fallback}`, err);
      return unknownMessage;
    }
    if (err.status >= 400 && err.status < 500) {
      logError(`[groups] ${fallback}`, err, { status: err.status, error: err.code });
      return fallback;
    }
  } else if (err instanceof WriteOutcomeUnknownError) {
    logError(`[groups] ${fallback}`, err);
    return unknownMessage;
  } else if (err instanceof XrpcResponseError) {
    if (err.error && specific && Object.hasOwn(specific, err.error)) {
      return specific[err.error];
    }
    if (err.status === 401 || err.status === 403) {
      return PERMISSION_MESSAGE;
    }
    if (err.status >= 500) {
      logError(`[groups] ${fallback}`, err);
      return unknownMessage;
    }
    if (err.status >= 400 && err.status < 500) {
      logError(`[groups] ${fallback}`, err, { status: err.status, error: err.error });
      return fallback;
    }
  } else if (err instanceof XrpcError) {
    logError(`[groups] ${fallback}`, err);
    return unknownMessage;
  }
  if (!(err instanceof SessionUnavailableError) && !(err instanceof ServiceAuthError)) {
    logError(`[groups] ${fallback}`, err);
  }
  return fallback;
}
