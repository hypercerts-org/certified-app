"use server";

// Server Actions for Personal & Group Account Settings:
// handle updates, password resets, elevated PDS sessions (Valkey-backed, 10m TTL),
// and email management. Pass `groupDid` to act on a non-self group (verified live
// against CGS as admin/owner); omit `groupDid` for the signed-in personal account.

import { isEmail, isHandle, normalizeHandle } from "@/lib/records/validate";
import { getOAuthSession, getOAuthSessionWithId, SessionUnavailableError } from "@/server/auth/dal";
import {
  callOAuthPds,
  callPublicPds,
  endElevatedSession,
  hasElevatedSession,
  readPdsError,
  startElevatedSession,
  verifyGroupPassword,
} from "@/server/auth/elevated-session";
import {
  callElevated,
  getUnlockMessage,
  runWithScope,
  type ScopeTarget,
} from "@/server/auth/scope";
import { resolveHandleFresh } from "@/server/external/identity";
import { tags } from "@/server/hypercerts/cache";
import { parseInput, text } from "@/server/hypercerts/write/action-input";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";
import type { ActionFailure, EmailInfoResult, SimpleResult, UnlockActionResult } from "./types";

const UNKNOWN_OUTCOME = "We couldn't confirm whether the change succeeded. Reload to check.";

/** Explicit scope resolution: `undefined` → personal; any string (even `""`) → group. */
const toScopeTarget = (groupDid?: string): ScopeTarget =>
  groupDid === undefined ? { kind: "personal" } : { kind: "group", groupDid };

function parseHandleInput(raw: unknown): string | null {
  const value = parseInput(text, raw);
  if (value === null) return null;
  const normalized = normalizeHandle(value);
  return isHandle(normalized) ? normalized : null;
}

function parseEmailInput(raw: unknown): string | null {
  const trimmed = parseInput(text, raw)?.trim();
  return trimmed !== undefined && isEmail(trimmed) ? trimmed : null;
}

async function expireHandleTags(did: string, handle: string) {
  await waitAndExpire(
    async () => (await resolveHandleFresh(did)) === handle,
    [tags.actor(did), tags.identity(did), tags.handle(handle), tags.explore()],
    5_000,
  );
}

// ---------------------------------------------------------------------------
// Handle updates
// ---------------------------------------------------------------------------

/** Updates the signed-in account's handle (subdomain or verified custom domain). */
export async function updateOwnHandle(rawHandle: string): Promise<SimpleResult> {
  const handle = parseHandleInput(rawHandle);
  if (!handle) return { ok: false, message: "Enter a valid username or domain name." };
  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: "Your session has ended. Sign in again." };

    const response = await callOAuthPds(session, "com.atproto.identity.updateHandle", {
      method: "POST",
      body: { handle },
    });
    if (!response.ok) {
      if (response.status >= 500) return { ok: false, message: UNKNOWN_OUTCOME };
      const pdsMessage = await readPdsError(
        response,
        "Couldn't update your username. Check that it's available or that the DNS record has propagated.",
      );
      if (/missing required scope/i.test(pdsMessage)) {
        return {
          ok: false,
          message:
            "Your current sign-in doesn't have permission to change your username. Sign out and sign back in, then try again.",
        };
      }
      return { ok: false, message: pdsMessage };
    }
    await expireHandleTags(session.did, handle);
    await trackServerEvent("Update handle", { props: { scope: "personal" } });
    return { ok: true };
  } catch (err) {
    if (err instanceof SessionUnavailableError) {
      return { ok: false, message: "Couldn't verify your session right now. Please try again." };
    }
    logError("[settings] updateOwnHandle failed", err);
    return { ok: false, message: UNKNOWN_OUTCOME };
  }
}

// upstream: cgs-account-management
/** Updates a non-self group's handle via its unlocked PDS session. */
export async function updateGroupAccountHandle(
  groupDid: string,
  rawHandle: string,
): Promise<SimpleResult> {
  const handle = parseHandleInput(rawHandle);
  if (!handle) return { ok: false, message: "Enter a valid username or domain name." };
  return runWithScope(
    { kind: "group", groupDid },
    "updateGroupAccountHandle",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const answer = await callElevated(
        scope,
        "com.atproto.identity.updateHandle",
        "Couldn't update the group's username.",
        { method: "POST", body: { handle } },
      );
      if (!answer.ok) return answer;
      await expireHandleTags(groupDid, handle);
      await trackServerEvent("Update handle", { props: { scope: "organization" } });
      return { ok: true };
    },
  );
}

// ---------------------------------------------------------------------------
// Elevated PDS sessions (personal when `groupDid` omitted, group when provided)
// ---------------------------------------------------------------------------

/** Opens a short-lived elevated PDS password session (personal or group). */
export async function unlockAccountSession(
  input: { password: string; authFactorToken?: string },
  groupDid?: string,
): Promise<UnlockActionResult> {
  const target = toScopeTarget(groupDid);
  const isGroup = target.kind === "group";
  const password = parseInput(text, input?.password) ?? "";
  const authFactorToken = parseInput(text, input?.authFactorToken)?.trim();
  if (!password) {
    return {
      ok: false,
      message: isGroup ? "Enter the group's password." : "Enter your account password.",
    };
  }
  if (authFactorToken && authFactorToken.length > 256) {
    return { ok: false, message: "Invalid verification code." };
  }
  return runWithScope(
    target,
    isGroup ? "unlockGroupSession" : "unlockPersonalSession",
    isGroup
      ? "Couldn't verify the group's password right now."
      : "Couldn't verify your password right now. Please try again.",
    async (scope) => {
      const result = await startElevatedSession(scope, password, authFactorToken || undefined);
      return { ok: true, status: result.status, message: getUnlockMessage(result.status) };
    },
  );
}

/** Closes and revokes the caller's elevated PDS session (personal or group). */
export async function lockAccountSession(groupDid?: string): Promise<SimpleResult> {
  if (groupDid === undefined) {
    try {
      const auth = await getOAuthSessionWithId();
      if (!auth) return { ok: true };
      await endElevatedSession({
        kind: "personal",
        callerDid: auth.session.did,
        sessionId: auth.sessionId,
      });
      return { ok: true };
    } catch (err) {
      logError("[settings] lockPersonalSession failed", err);
      return { ok: false, message: "Couldn't lock the session right now." };
    }
  }
  return runWithScope(
    { kind: "group", groupDid },
    "lockGroupSession",
    "Couldn't lock the group session right now.",
    async (scope) => {
      await endElevatedSession(scope);
      return { ok: true };
    },
  );
}

/** Whether the caller already has an unlocked elevated session for `groupDid`. */
export async function getGroupAccountStatus(
  groupDid: string,
): Promise<{ ok: true; unlocked: boolean } | ActionFailure> {
  return runWithScope(
    { kind: "group", groupDid },
    "getGroupAccountStatus",
    "Couldn't check group unlock status.",
    async (scope) => ({ ok: true, unlocked: await hasElevatedSession(scope) }),
  );
}

/** Reads the group account's sign-in email via the unlocked group session. */
export async function getGroupAccountEmail(groupDid: string): Promise<EmailInfoResult> {
  return runWithScope(
    { kind: "group", groupDid },
    "getGroupAccountEmail",
    "Couldn't read the group's email right now.",
    async (scope) => {
      const answer = await callElevated(
        scope,
        "com.atproto.server.getSession",
        "Couldn't read the group's email.",
      );
      if (!answer.ok) return answer;
      const body = (await answer.response.json()) as { email?: string; emailConfirmed?: boolean };
      return {
        ok: true,
        email: typeof body.email === "string" ? body.email : null,
        emailConfirmed: Boolean(body.emailConfirmed),
      };
    },
  );
}

// ---------------------------------------------------------------------------
// Email management & password resets (personal or group)
// ---------------------------------------------------------------------------

/** Requests an email update on the PDS (sends confirmation code if required). */
export async function requestEmailUpdate(
  groupDid?: string,
): Promise<{ ok: true; tokenRequired: boolean } | ActionFailure> {
  const target = toScopeTarget(groupDid);
  return runWithScope(
    target,
    target.kind === "group" ? "requestGroupAccountEmailUpdate" : "requestPersonalEmailUpdate",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const answer = await callElevated(
        scope,
        "com.atproto.server.requestEmailUpdate",
        "Couldn't start the email change.",
        { method: "POST" },
      );
      if (!answer.ok) return answer;
      const body = (await answer.response.json()) as { tokenRequired?: boolean };
      return { ok: true as const, tokenRequired: Boolean(body.tokenRequired) };
    },
  );
}

/** Saves a new email address via the unlocked PDS session. */
export async function updateAccountEmail(
  input: { email: string; token?: string },
  groupDid?: string,
): Promise<SimpleResult> {
  const email = parseEmailInput(input?.email);
  if (!email) return { ok: false, message: "Enter a valid email address." };
  const token = parseInput(text, input?.token)?.trim() ?? "";
  const target = toScopeTarget(groupDid);
  const isGroup = target.kind === "group";
  const subject = isGroup ? "the group's email" : "your email address";
  return runWithScope(
    target,
    isGroup ? "updateGroupAccountEmail" : "updatePersonalEmail",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const answer = await callElevated(
        scope,
        "com.atproto.server.updateEmail",
        `Couldn't update ${subject}.`,
        { method: "POST", body: token ? { email, token } : { email } },
      );
      return answer.ok ? { ok: true } : answer;
    },
  );
}

/** Sends a confirmation code to the account's current email address. */
export async function requestEmailConfirmation(groupDid?: string): Promise<SimpleResult> {
  const target = toScopeTarget(groupDid);
  return runWithScope(
    target,
    target.kind === "group"
      ? "requestGroupAccountEmailConfirmation"
      : "requestPersonalEmailConfirmation",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const answer = await callElevated(
        scope,
        "com.atproto.server.requestEmailConfirmation",
        "Couldn't send the confirmation code.",
        { method: "POST" },
      );
      return answer.ok ? { ok: true } : answer;
    },
  );
}

/** Confirms the account's email address with the emailed code. */
export async function confirmAccountEmail(
  input: { email: string; token: string },
  groupDid?: string,
): Promise<SimpleResult> {
  const email = parseEmailInput(input?.email);
  const token = parseInput(text, input?.token)?.trim() ?? "";
  const target = toScopeTarget(groupDid);
  const isGroup = target.kind === "group";
  if (!email || !token) {
    return {
      ok: false,
      message: isGroup
        ? "Enter the email and confirmation code."
        : "Enter your email and confirmation code.",
    };
  }
  const subject = isGroup ? "the group's email" : "your email address";
  return runWithScope(
    target,
    isGroup ? "confirmGroupAccountEmail" : "confirmPersonalEmail",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const answer = await callElevated(
        scope,
        "com.atproto.server.confirmEmail",
        `Couldn't confirm ${subject}.`,
        { method: "POST", body: { email, token } },
      );
      return answer.ok ? { ok: true } : answer;
    },
  );
}

/** Sends a password reset code via the account's PDS. */
export async function requestPasswordReset(
  rawEmail: string,
  groupDid?: string,
): Promise<SimpleResult> {
  const email = parseEmailInput(rawEmail);
  if (!email) return { ok: false, message: "Enter a valid email address." };
  const target = toScopeTarget(groupDid);
  return runWithScope(
    target,
    target.kind === "group" ? "requestGroupAccountPasswordReset" : "requestOwnPasswordReset",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const targetDid = scope.kind === "group" ? scope.groupDid : scope.callerDid;
      const response = await callPublicPds(targetDid, "com.atproto.server.requestPasswordReset", {
        email,
      });
      if (!response.ok) {
        if (response.status >= 500) return { ok: false, message: UNKNOWN_OUTCOME };
        return {
          ok: false,
          message: await readPdsError(response, "Couldn't send the reset code."),
        };
      }
      return { ok: true };
    },
  );
}

/**
 * Completes a password reset with the emailed code and a new password. For
 * groups, verifies the reset actually applied to `groupDid` (not another
 * account whose email was entered by mistake).
 */
export async function confirmPasswordReset(
  input: { token: string; password: string },
  groupDid?: string,
): Promise<SimpleResult> {
  const token = parseInput(text, input?.token)?.trim() ?? "";
  const password = parseInput(text, input?.password) ?? "";
  const target = toScopeTarget(groupDid);
  const isGroup = target.kind === "group";
  if (!token) {
    return {
      ok: false,
      message: isGroup
        ? "Enter the reset code from the email."
        : "Enter the reset code from your email.",
    };
  }
  if (password.length < 8) {
    return { ok: false, message: "Password must be at least 8 characters." };
  }
  const subject = isGroup ? "the group's password" : "your password";
  return runWithScope(
    target,
    isGroup ? "confirmGroupAccountPasswordReset" : "confirmOwnPasswordReset",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const targetDid = scope.kind === "group" ? scope.groupDid : scope.callerDid;
      const response = await callPublicPds(targetDid, "com.atproto.server.resetPassword", {
        token,
        password,
      });
      if (!response.ok) {
        if (response.status >= 500) return { ok: false, message: UNKNOWN_OUTCOME };
        return { ok: false, message: await readPdsError(response, `Couldn't reset ${subject}.`) };
      }
      if (scope.kind === "group") {
        const appliedToGroup = await verifyGroupPassword(scope.groupDid, password).catch(
          () => true,
        );
        if (!appliedToGroup) {
          return {
            ok: false,
            message:
              "That reset code belonged to a different account, not this group — so that account's password changed, but this group's password did not. Enter the group's own sign-in email.",
          };
        }
      }
      return { ok: true };
    },
  );
}
