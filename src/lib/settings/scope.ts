import "server-only";

import { getOAuthSessionWithId } from "@/lib/auth/dal";
import {
  callElevatedPds,
  type ElevatedScope,
  type EstablishResult,
  readPdsError,
} from "@/lib/auth/elevated-session";
import { canEdit } from "@/lib/cgs";
import { logError } from "@/lib/log";
import { isDid, isEmail, isHandle, normalizeHandle } from "@/lib/validate";
import type { ActionFailure } from "./types";

const LOCKED: ActionFailure = { ok: false, locked: true, message: "Unlock to continue." };
const UNKNOWN_OUTCOME = "We couldn't confirm whether the change succeeded. Reload to check.";

/**
 * Calls `nsid` on the elevated PDS session, translating `"locked"` and non-2xx
 * HTTP answers into standard `ActionFailure` results. 5xx answers on mutating
 * POST calls are reported as an unknown outcome, never a definitive failure.
 */
export async function callElevated(
  scope: ElevatedScope,
  nsid: string,
  fallbackError: string,
  options?: { method?: "GET" | "POST"; body?: Record<string, unknown> },
): Promise<{ ok: true; response: Response } | ActionFailure> {
  const r = await callElevatedPds(scope, nsid, options);
  if (r.kind === "locked") return LOCKED;
  if (!r.response.ok) {
    if (options?.method === "POST" && r.response.status >= 500) {
      return { ok: false, message: UNKNOWN_OUTCOME };
    }
    return { ok: false, message: await readPdsError(r.response, fallbackError) };
  }
  return { ok: true, response: r.response };
}

export function cleanHandle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = normalizeHandle(raw);
  return isHandle(normalized) ? normalized : null;
}

export function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return isEmail(trimmed) ? trimmed : null;
}

export function unlockMessage(status: EstablishResult["status"]): string | undefined {
  switch (status) {
    case "rateLimited":
      return "Too many attempts. Wait a few minutes before trying again.";
    case "unavailable":
      return "Unlock is temporarily unavailable. Please try again shortly.";
    default:
      return undefined;
  }
}

async function personalScope(): Promise<
  { ok: true; scope: ElevatedScope; did: string } | ActionFailure
> {
  const auth = await getOAuthSessionWithId();
  if (!auth) return { ok: false, message: "Your session has ended. Sign in again." };
  return {
    ok: true,
    scope: { kind: "personal", callerDid: auth.session.did, sessionId: auth.sessionId },
    did: auth.session.did,
  };
}

async function groupAdminScope(
  groupDid: string,
): Promise<{ ok: true; scope: ElevatedScope; callerDid: string } | ActionFailure> {
  if (typeof groupDid !== "string" || !isDid(groupDid)) {
    return { ok: false, message: "Invalid group." };
  }
  const auth = await getOAuthSessionWithId();
  if (!auth) return { ok: false, message: "Your session has ended. Sign in again." };
  if (!(await canEdit(auth.session, groupDid))) {
    return { ok: false, message: "Only admins and owners can manage this group's account." };
  }
  return {
    ok: true,
    scope: { kind: "group", callerDid: auth.session.did, groupDid, sessionId: auth.sessionId },
    callerDid: auth.session.did,
  };
}

/** Whose elevated session an action uses: the signed-in account's, or a group's it manages. */
export type ScopeTarget = { kind: "personal" } | { kind: "group"; groupDid: string };

/**
 * Runs `work` in `target`'s elevated scope. A failure to resolve the scope is
 * returned as is; anything thrown is logged as `logName` and answered with
 * `fallbackError`.
 */
export async function runWithScope<T>(
  target: ScopeTarget,
  logName: string,
  fallbackError: string,
  work: (scope: ElevatedScope) => Promise<T | ActionFailure>,
): Promise<T | ActionFailure> {
  try {
    const resolved =
      target.kind === "group" ? await groupAdminScope(target.groupDid) : await personalScope();
    if (!resolved.ok) return resolved;
    return await work(resolved.scope);
  } catch (err) {
    logError(
      `[settings] ${logName} failed`,
      err,
      target.kind === "group" ? { groupDid: target.groupDid } : undefined,
    );
    return { ok: false, message: fallbackError };
  }
}
