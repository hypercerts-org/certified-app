"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { forgetMemberships } from "@/lib/hypercerts/cgs-members";
import { parseInput, text } from "@/lib/hypercerts/action-input";
import { tags } from "@/lib/hypercerts/cache";
import { logError } from "@/lib/log";
import { returnPath } from "@/lib/validate";
import { endAppSession } from "./session";

/**
 * Signs this browser out and goes to `next` (a path on this site, default
 * `/welcome`). The account's OAuth tokens are shared by all its browsers,
 * so they are revoked only when this was the last one. Any elevated password
 * sessions opened by this browser are ended inside `endAppSession`.
 */
export async function signOut(form?: FormData): Promise<void> {
  try {
    const session = await endAppSession({ revokeIfLast: true });
    if (session) await forgetMemberships(session.did);
  } catch (err) {
    // The cookie is already cleared; a Valkey failure leaves at most an orphaned
    // session record, which expires.
    logError("[auth] sign-out cleanup failed", err);
  }
  // Flush the browser's private `"use cache: private"` session cache so the
  // redirect never observes the previous signed-in state.
  updateTag(tags.session());
  const next = parseInput(text, form?.get("next"));
  redirect(next ? returnPath(next) : "/welcome");
}
