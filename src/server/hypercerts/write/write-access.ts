// Whether the signed-in user may write to repository `repo`, and isn't writing
// too fast: the check every write's Server Action makes before it writes. CGS
// is asked live (writes never trust the memberships cached for display, see
// memberships.ts).
import "server-only";

import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { getOAuthSession } from "@/server/auth/dal";
import { canEdit, isMember } from "@/server/groups/cgs-members";
import { consumeRateLimit } from "@/server/http/rate-limit";

/** What one user may write in a minute, of every kind and to every repository together. */
const MAX_WRITES_PER_MINUTE = 120;

/**
 * Who may write. "member": the account itself, or any member of the
 * organization (creating records, social writes). "editor": the account
 * itself, or the organization's admins and owners (editing and deleting).
 */
type WriteGate = "member" | "editor";

/**
 * The session, when it may write to `repo` past `gate`; else why not.
 * `asOrganization`: the write goes to an organization (through CGS), not the user's
 * own repository; false when signed out.
 */
type WriteAccess =
  | { ok: true; session: OAuthSession; asOrganization: boolean }
  | { ok: false; reason: "signed-out" | "too-fast" | "forbidden"; asOrganization: boolean };

/**
 * Checks that the signed-in user may write to `repo`, and counts the write.
 * An action that writes many records at once also limits those itself.
 * `rateLimited: false` is for the Bluesky sync, which calls once per follow and
 * limits its scans itself.
 */
export async function authorizeWrite(
  repo: l.DidString,
  gate: WriteGate,
  { rateLimited = true }: { rateLimited?: boolean } = {},
): Promise<WriteAccess> {
  const session = await getOAuthSession();
  if (!session) return { ok: false, reason: "signed-out", asOrganization: false };
  const asOrganization = repo !== session.did;
  if (rateLimited && !(await consumeRateLimit(`write:${session.did}`, MAX_WRITES_PER_MINUTE))) {
    return { ok: false, reason: "too-fast", asOrganization };
  }
  const allowed = gate === "member" ? await isMember(session, repo) : await canEdit(session, repo);
  return allowed
    ? { ok: true, session, asOrganization }
    : { ok: false, reason: "forbidden", asOrganization };
}
