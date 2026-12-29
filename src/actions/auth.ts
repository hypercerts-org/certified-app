"use server";

// Server Action that signs this browser out.

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getSignInHref, toReturnPath } from "@/lib/records/validate";
import { endAppSession } from "@/server/auth/session";
import { clearCachedMemberships } from "@/server/groups/cgs-members";
import { tags } from "@/server/hypercerts/cache";
import { parseInput, text } from "@/server/hypercerts/write/action-input";
import { logError } from "@/server/telemetry/log";

/**
 * Safe post-sign-out destination. Unlike `toReturnPath` (which strips `/sign-in`
 * so sign-in pages never nest), signing out may land on `/sign-in` or
 * `/sign-in?returnTo=<safe>` so `<SignInAgain>` does not loop back to the page
 * that prompted re-authentication.
 */
function getSignOutPath(value: string): string {
  if (value === "/sign-in") return "/sign-in";
  if (value.startsWith("/sign-in?")) {
    const raw = new URL(value, "http://localhost").searchParams.get("returnTo");
    return raw ? getSignInHref(toReturnPath(raw)) : "/sign-in";
  }
  return toReturnPath(value);
}

/**
 * Signs this browser out and goes to `next` (a path on this site, default
 * `/welcome`). The account's OAuth tokens are shared by all its browsers,
 * so they are revoked only when this was the last one. Any elevated password
 * sessions opened by this browser are ended inside `endAppSession`.
 */
export async function signOut(form?: FormData): Promise<void> {
  try {
    const session = await endAppSession({ revokeIfLast: true });
    if (session) await clearCachedMemberships(session.did);
  } catch (err) {
    // The cookie is already cleared; a Valkey failure leaves at most an orphaned
    // session record, which expires.
    logError("[auth] sign-out cleanup failed", err);
  }
  // Flush the browser's private `"use cache: private"` session cache so the
  // redirect never observes the previous signed-in state.
  updateTag(tags.session());
  const next = parseInput(text, form?.get("next"));
  redirect(next ? getSignOutPath(next) : "/welcome");
}
