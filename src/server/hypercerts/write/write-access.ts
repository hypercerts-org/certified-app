// Whether the signed-in user may write to repository `repo`: the check every
// write's Server Action makes before it writes. CGS is asked live (writes
// never trust the memberships cached for display, see memberships.ts).
import "server-only";

import type { OAuthSession } from "@atproto/oauth-client-node";
import { getOAuthSession } from "@/server/auth/dal";
import { canEdit, isMember } from "@/server/groups/cgs-members";

/**
 * Who may write. "member": the account itself, or any member of the
 * organization (creating records, social writes). "editor": the account
 * itself, or the organization's admins and owners (editing and deleting).
 */
type WriteGate = "member" | "editor";

/**
 * The session, when it may write to `repo` past `gate`; else why not.
 * `asOrg`: the write goes to an organization (through CGS), not the user's
 * own repository; false when signed out.
 */
type WriteAccess =
  | { ok: true; session: OAuthSession; asOrg: boolean }
  | { ok: false; reason: "signed-out" | "forbidden"; asOrg: boolean };

const PRODUCTION_PDS_HOST = "certified.one";
const PRODUCTION_CGS_HOST = "groups.certified.app";

export const PREVIEW_WRITE_BLOCKED = "Writes are disabled in preview deployments.";

/**
 * Blocks writes from Vercel preview deployments pointed at the production
 * Certified PDS (`certified.one`) or production CGS (`groups.certified.app`)
 * unless explicitly opted in via `ALLOW_PREVIEW_LIVE_WRITES=1`.
 */
export function isPreviewLiveWriteBlocked(): boolean {
  if (process.env.VERCEL_ENV !== "preview") return false;
  if (process.env.ALLOW_PREVIEW_LIVE_WRITES === "1") return false;
  const pdsUrl = process.env.CERTIFIED_PDS_URL?.trim() || "https://certified.one";
  const cgsUrl = process.env.CGS_URL?.trim() || "https://groups.certified.app";
  try {
    return (
      new URL(pdsUrl).hostname.toLowerCase() === PRODUCTION_PDS_HOST ||
      new URL(cgsUrl).hostname.toLowerCase() === PRODUCTION_CGS_HOST
    );
  } catch {
    return true;
  }
}

export async function authorizeWrite(repo: string, gate: WriteGate): Promise<WriteAccess> {
  if (isPreviewLiveWriteBlocked()) return { ok: false, reason: "forbidden", asOrg: false };
  const session = await getOAuthSession();
  if (!session) return { ok: false, reason: "signed-out", asOrg: false };
  const asOrg = repo !== session.did;
  const allowed = gate === "member" ? await isMember(session, repo) : await canEdit(session, repo);
  return allowed ? { ok: true, session, asOrg } : { ok: false, reason: "forbidden", asOrg };
}
