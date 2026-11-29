"use server";

// Server Actions for Personal & Group Account Settings:
// handle updates, password resets, elevated PDS sessions (Valkey-backed, 10m TTL),
// and email management (personal and non-self group accounts share the same
// elevated PDS helpers).

import { updateTag } from "next/cache";
import { getOAuthSession, SessionUnavailableError } from "@/lib/auth/dal";
import {
  callOAuthPds,
  callPublicPds,
  type ElevatedScope,
  endElevatedSession,
  establishElevatedSession,
  hasElevatedSession,
  readPdsError,
  verifyGroupPassword,
} from "@/lib/auth/elevated-session";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import { resolveHandleFresh } from "@/lib/identity";
import { logError } from "@/lib/log";
import {
  callElevated,
  cleanEmail,
  cleanHandle,
  groupAdminScope,
  personalScope,
  unlockMessage,
} from "./scope";
import type { ActionFailure, EmailInfoResult, SimpleResult, UnlockActionResult } from "./types";

// ---------------------------------------------------------------------------
// Shared personal/group helpers (keep exported personal & group action names)
// ---------------------------------------------------------------------------

type ScopeTarget = { kind: "personal" } | { kind: "group"; groupDid: string };

const UNKNOWN_OUTCOME = "We couldn't confirm whether the change succeeded. Reload to check.";

async function resolveScope(target: ScopeTarget) {
  return target.kind === "group" ? groupAdminScope(target.groupDid) : personalScope();
}

async function runWithScope<T>(
  target: ScopeTarget,
  logName: string,
  fallbackError: string,
  work: (scope: ElevatedScope) => Promise<T | ActionFailure>,
): Promise<T | ActionFailure> {
  try {
    const resolved = await resolveScope(target);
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

async function runUnlock(
  input: { password: string; authFactorToken?: string },
  target: ScopeTarget,
): Promise<UnlockActionResult> {
  const isGroup = target.kind === "group";
  const password = typeof input?.password === "string" ? input.password : "";
  const authFactorToken =
    typeof input?.authFactorToken === "string" ? input.authFactorToken.trim() : undefined;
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
      const result = await establishElevatedSession(scope, password, authFactorToken || undefined);
      return { ok: true, status: result.status, message: unlockMessage(result.status) };
    },
  );
}

const PERSONAL: ScopeTarget = { kind: "personal" };
const groupTarget = (groupDid: string): ScopeTarget => ({ kind: "group", groupDid });

async function runRequestEmailUpdate(target: ScopeTarget) {
  return runWithScope(
    target,
    target.kind === "group" ? "requestGroupAccountEmailUpdate" : "requestPersonalEmailUpdate",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const r = await callElevated(
        scope,
        "com.atproto.server.requestEmailUpdate",
        "Couldn't start the email change.",
        { method: "POST" },
      );
      if (!r.ok) return r;
      const data = (await r.response.json()) as { tokenRequired?: boolean };
      return { ok: true as const, tokenRequired: Boolean(data.tokenRequired) };
    },
  );
}

async function runUpdateEmail(
  input: { email: string; token?: string },
  target: ScopeTarget,
): Promise<SimpleResult> {
  const email = cleanEmail(input?.email);
  if (!email) return { ok: false, message: "Enter a valid email address." };
  const token = typeof input?.token === "string" ? input.token.trim() : "";
  const isGroup = target.kind === "group";
  const subject = isGroup ? "the group's email" : "your email address";
  return runWithScope(
    target,
    isGroup ? "updateGroupAccountEmail" : "updatePersonalEmail",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const r = await callElevated(
        scope,
        "com.atproto.server.updateEmail",
        `Couldn't update ${subject}.`,
        {
          method: "POST",
          body: token ? { email, token } : { email },
        },
      );
      return r.ok ? { ok: true } : r;
    },
  );
}

async function runRequestEmailConfirmation(target: ScopeTarget): Promise<SimpleResult> {
  return runWithScope(
    target,
    target.kind === "group"
      ? "requestGroupAccountEmailConfirmation"
      : "requestPersonalEmailConfirmation",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const r = await callElevated(
        scope,
        "com.atproto.server.requestEmailConfirmation",
        "Couldn't send the confirmation code.",
        { method: "POST" },
      );
      return r.ok ? { ok: true } : r;
    },
  );
}

async function runConfirmEmail(
  input: { email: string; token: string },
  target: ScopeTarget,
): Promise<SimpleResult> {
  const email = cleanEmail(input?.email);
  const token = typeof input?.token === "string" ? input.token.trim() : "";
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
      const r = await callElevated(
        scope,
        "com.atproto.server.confirmEmail",
        `Couldn't confirm ${subject}.`,
        { method: "POST", body: { email, token } },
      );
      return r.ok ? { ok: true } : r;
    },
  );
}

async function runRequestPasswordReset(
  rawEmail: string,
  target: ScopeTarget,
): Promise<SimpleResult> {
  const email = cleanEmail(rawEmail);
  if (!email) return { ok: false, message: "Enter a valid email address." };
  return runWithScope(
    target,
    target.kind === "group" ? "requestGroupAccountPasswordReset" : "requestOwnPasswordReset",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const targetDid = scope.kind === "group" ? scope.groupDid : scope.callerDid;
      const res = await callPublicPds(targetDid, "com.atproto.server.requestPasswordReset", {
        email,
      });
      if (!res.ok) {
        if (res.status >= 500) return { ok: false, message: UNKNOWN_OUTCOME };
        return { ok: false, message: await readPdsError(res, "Couldn't send the reset code.") };
      }
      return { ok: true };
    },
  );
}

async function runConfirmPasswordReset(
  input: { token: string; password: string },
  target: ScopeTarget,
): Promise<SimpleResult> {
  const token = typeof input?.token === "string" ? input.token.trim() : "";
  const password = typeof input?.password === "string" ? input.password : "";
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
      const res = await callPublicPds(targetDid, "com.atproto.server.resetPassword", {
        token,
        password,
      });
      if (!res.ok) {
        if (res.status >= 500) return { ok: false, message: UNKNOWN_OUTCOME };
        return { ok: false, message: await readPdsError(res, `Couldn't reset ${subject}.`) };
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

async function expireHandleTags(did: string, handle: string) {
  await waitForIndex(async () => (await resolveHandleFresh(did)) === handle, 5_000);
  updateTag(tags.actor(did));
  updateTag(tags.identity(did));
  updateTag(tags.handle(handle));
  updateTag(tags.explore());
}

// ---------------------------------------------------------------------------
// Personal Account: Handle, Password Reset, Unlock / Lock, Email
// ---------------------------------------------------------------------------

/** Updates the signed-in account's handle (subdomain or verified custom domain). */
export async function updateOwnHandle(rawHandle: string): Promise<SimpleResult> {
  const handle = cleanHandle(rawHandle);
  if (!handle) return { ok: false, message: "Enter a valid handle or domain name." };
  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: "Your session has ended. Sign in again." };

    const res = await callOAuthPds(session, "com.atproto.identity.updateHandle", {
      method: "POST",
      body: { handle },
    });
    if (!res.ok) {
      if (res.status >= 500) return { ok: false, message: UNKNOWN_OUTCOME };
      const pdsMessage = await readPdsError(
        res,
        "Couldn't update your handle. Check that it's available or that the DNS record has propagated.",
      );
      if (/missing required scope/i.test(pdsMessage)) {
        return {
          ok: false,
          message:
            "Your current sign-in doesn't have permission to change your handle. Sign out and sign back in, then try again.",
        };
      }
      return { ok: false, message: pdsMessage };
    }
    await expireHandleTags(session.did, handle);
    return { ok: true };
  } catch (err) {
    if (err instanceof SessionUnavailableError) {
      return { ok: false, message: "Couldn't verify your session right now. Please try again." };
    }
    logError("[settings] updateOwnHandle failed", err);
    return { ok: false, message: UNKNOWN_OUTCOME };
  }
}

/** Sends a password reset code to the signed-in user's email via their PDS. */
export async function requestOwnPasswordReset(rawEmail: string): Promise<SimpleResult> {
  return runRequestPasswordReset(rawEmail, PERSONAL);
}

/** Completes a personal password reset using the emailed code and a new password. */
export async function confirmOwnPasswordReset(input: {
  token: string;
  password: string;
}): Promise<SimpleResult> {
  return runConfirmPasswordReset(input, PERSONAL);
}

/** Opens the short-lived elevated PDS password session for the signed-in user. */
export async function unlockPersonalSession(input: {
  password: string;
  authFactorToken?: string;
}): Promise<UnlockActionResult> {
  return runUnlock(input, PERSONAL);
}

/** Closes and revokes the caller's personal elevated PDS session. */
export async function lockPersonalSession(): Promise<SimpleResult> {
  try {
    const session = await getOAuthSession();
    if (!session) return { ok: true };
    await endElevatedSession({ kind: "personal", callerDid: session.did });
    return { ok: true };
  } catch (err) {
    logError("[settings] lockPersonalSession failed", err);
    return { ok: false, message: "Couldn't lock the session right now." };
  }
}

/** Requests an email update on the personal PDS (sends confirmation code if required). */
export async function requestPersonalEmailUpdate(): Promise<
  { ok: true; tokenRequired: boolean } | ActionFailure
> {
  return runRequestEmailUpdate(PERSONAL);
}

/** Saves a new email address on the personal PDS. */
export async function updatePersonalEmail(input: {
  email: string;
  token?: string;
}): Promise<SimpleResult> {
  return runUpdateEmail(input, PERSONAL);
}

/** Sends a confirmation code to the signed-in account's current email address. */
export async function requestPersonalEmailConfirmation(): Promise<SimpleResult> {
  return runRequestEmailConfirmation(PERSONAL);
}

/** Confirms the signed-in account's email address with the emailed code. */
export async function confirmPersonalEmail(input: {
  email: string;
  token: string;
}): Promise<SimpleResult> {
  return runConfirmEmail(input, PERSONAL);
}

// ---------------------------------------------------------------------------
// Group Account PDS Management (Admin / Owner only, verified live against CGS)
// ---------------------------------------------------------------------------

/** Whether the caller already has an unlocked elevated session for `groupDid`. */
export async function getGroupAccountStatus(
  groupDid: string,
): Promise<{ ok: true; unlocked: boolean } | ActionFailure> {
  return runWithScope(
    groupTarget(groupDid),
    "getGroupAccountStatus",
    "Couldn't check group unlock status.",
    async (scope) => ({ ok: true, unlocked: await hasElevatedSession(scope) }),
  );
}

/** Opens an elevated PDS session against `groupDid` with the group's password (admin/owner). */
export async function unlockGroupSession(
  groupDid: string,
  input: { password: string; authFactorToken?: string },
): Promise<UnlockActionResult> {
  return runUnlock(input, groupTarget(groupDid));
}

/** Closes and revokes the elevated PDS session for `groupDid`. */
export async function lockGroupSession(groupDid: string): Promise<SimpleResult> {
  return runWithScope(
    groupTarget(groupDid),
    "lockGroupSession",
    "Couldn't lock the group session right now.",
    async (scope) => {
      await endElevatedSession(scope);
      return { ok: true };
    },
  );
}

/** Reads the group account's sign-in email via the unlocked group session. */
export async function readGroupAccountEmail(groupDid: string): Promise<EmailInfoResult> {
  return runWithScope(
    groupTarget(groupDid),
    "readGroupAccountEmail",
    "Couldn't read the group's email right now.",
    async (scope) => {
      const r = await callElevated(
        scope,
        "com.atproto.server.getSession",
        "Couldn't read the group's email.",
      );
      if (!r.ok) return r;
      const data = (await r.response.json()) as { email?: string; emailConfirmed?: boolean };
      return {
        ok: true,
        email: typeof data.email === "string" ? data.email : null,
        emailConfirmed: Boolean(data.emailConfirmed),
      };
    },
  );
}

/** Updates a non-self group's handle via its unlocked PDS session. */
export async function updateGroupAccountHandle(
  groupDid: string,
  rawHandle: string,
): Promise<SimpleResult> {
  const handle = cleanHandle(rawHandle);
  if (!handle) return { ok: false, message: "Enter a valid handle or domain name." };
  return runWithScope(
    groupTarget(groupDid),
    "updateGroupAccountHandle",
    UNKNOWN_OUTCOME,
    async (scope) => {
      const r = await callElevated(
        scope,
        "com.atproto.identity.updateHandle",
        "Couldn't update the group's handle.",
        { method: "POST", body: { handle } },
      );
      if (!r.ok) return r;
      await expireHandleTags(groupDid, handle);
      return { ok: true };
    },
  );
}

/** Requests an email update for a non-self group via its unlocked PDS session. */
export async function requestGroupAccountEmailUpdate(
  groupDid: string,
): Promise<{ ok: true; tokenRequired: boolean } | ActionFailure> {
  return runRequestEmailUpdate(groupTarget(groupDid));
}

/** Saves a new email address for a non-self group via its unlocked PDS session. */
export async function updateGroupAccountEmail(
  groupDid: string,
  input: { email: string; token?: string },
): Promise<SimpleResult> {
  return runUpdateEmail(input, groupTarget(groupDid));
}

/** Requests email confirmation for a non-self group's current email. */
export async function requestGroupAccountEmailConfirmation(
  groupDid: string,
): Promise<SimpleResult> {
  return runRequestEmailConfirmation(groupTarget(groupDid));
}

/** Confirms a non-self group's email with the emailed code. */
export async function confirmGroupAccountEmail(
  groupDid: string,
  input: { email: string; token: string },
): Promise<SimpleResult> {
  return runConfirmEmail(input, groupTarget(groupDid));
}

/** Requests a password reset code for a non-self group's mailbox (admin/owner). */
export async function requestGroupAccountPasswordReset(
  groupDid: string,
  rawEmail: string,
): Promise<SimpleResult> {
  return runRequestPasswordReset(rawEmail, groupTarget(groupDid));
}

/**
 * Resets a non-self group's password with the emailed code, then verifies that
 * the reset actually applied to `groupDid` (not a different account whose email
 * was entered by mistake).
 */
export async function confirmGroupAccountPasswordReset(
  groupDid: string,
  input: { token: string; password: string },
): Promise<SimpleResult> {
  return runConfirmPasswordReset(input, groupTarget(groupDid));
}
