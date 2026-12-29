// What a failed write tells the user, where several actions say the same.
import "server-only";

import type { WriteFailure } from "@/server/hypercerts/write/sdk";

/** A personal write refused: the sign-in lacks the scope it needs. */
export const SIGN_IN_DOESNT_ALLOW = "Your sign-in doesn't allow this. Sign out and sign in again.";

type Messages<Reason extends string> = Record<Reason, string>;

/** Why an action that writes failed. Edits can also fail on a "conflict". */
export type ActionFailure = WriteFailure | "signed-out";

/** What an action that failed answers: why, and what to tell the user. */
export type ActionFailed<Reason extends string = ActionFailure> = {
  ok: false;
  reason: Reason;
  message: string;
};

/**
 * The answer of an action that failed for `reason`, with what `messages` says
 * about it. Pass `asOrganization` when `messages.forbidden` speaks of a group: for a
 * personal account (false), a refusal means the sign-in lacks a permission.
 * Writing too fast says the same everywhere.
 */
export function buildFailure<Reason extends string>(
  reason: Reason | "too-fast",
  messages: Messages<NoInfer<Reason>>,
  asOrganization = true,
): ActionFailed<Reason | "unavailable"> {
  if (reason === "too-fast") return buildTooFastFailure();
  const message =
    reason === "forbidden" && !asOrganization ? SIGN_IN_DOESNT_ALLOW : messages[reason];
  return { ok: false, reason, message };
}

/** The answer when what the user entered can't be used, with what to fix. */
export function buildInvalidFailure(message: string): ActionFailed<"invalid"> {
  return { ok: false, reason: "invalid", message };
}

/** The answer when the account has written more in the last minute than it may. */
export function buildTooFastFailure(): ActionFailed<"unavailable"> {
  return {
    ok: false,
    reason: "unavailable",
    message: "You're doing that too quickly. Wait a minute and try again.",
  };
}

/**
 * The messages for publishing, editing and deleting a record the workspace
 * forms make (`noun`: "activity", "project"), by why the write failed.
 */
export function getRecordMessages(noun: string): {
  publish: Messages<WriteFailure | "signed-out">;
  edit: Messages<WriteFailure | "signed-out" | "conflict">;
  delete: Messages<WriteFailure | "signed-out" | "conflict">;
} {
  return {
    publish: {
      "signed-out": "Your session has ended. Sign in again to publish.",
      forbidden: "You can't publish for this account. Check that you're still a member.",
      invalid: `The ${noun} couldn't be published as entered.`,
      unknown: `We couldn't confirm whether the ${noun} was published. Check your workspace before trying again.`,
      unavailable: `The ${noun} couldn't be published right now. Your draft is still here; please try again.`,
    },
    edit: {
      "signed-out": "Your session has ended. Sign in again to save changes.",
      conflict: `This ${noun} was changed somewhere else. Reload to see the latest version.`,
      forbidden: `Only the account itself and a group's admins and owners can edit this ${noun}.`,
      invalid: "The changes couldn't be saved as entered.",
      unknown: `We couldn't confirm whether your changes were saved. Reload the ${noun} before trying again.`,
      unavailable: "Couldn't save right now. Your changes are still here; please try again.",
    },
    delete: {
      "signed-out": `Your session has ended. Sign in again to delete this ${noun}.`,
      conflict: `This ${noun} changed while deleting. Reload and try again.`,
      forbidden: `Only the account itself and a group's admins and owners can delete this ${noun}.`,
      invalid: `This ${noun} couldn't be deleted.`,
      unknown: `We couldn't confirm whether the ${noun} was deleted. Reload to check.`,
      unavailable: `Couldn't delete the ${noun} right now. Please try again.`,
    },
  };
}
