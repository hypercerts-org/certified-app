// What a failed write tells the user, where several actions say the same.
import "server-only";

import type { WriteFailure } from "@/server/hypercerts/write/sdk";

/** A personal write refused: the sign-in lacks the scope it needs. */
export const SIGN_IN_DOESNT_ALLOW = "Your sign-in doesn't allow this. Sign out and sign in again.";

type Messages<Reason extends string> = Record<Reason, string>;

/**
 * The messages for publishing, editing and deleting a record the workspace
 * forms make (`noun`: "activity", "project"), by why the write failed.
 */
export function recordMessages(noun: string): {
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
