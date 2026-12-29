// Who may open a workspace, and the notice shown to those who can't.

import { Text } from "@hypercerts-org/ui-react";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { SignInAgain } from "@/components/accounts/sign-out-form";
import type { SwitchIdentity } from "@/components/accounts/switched-toast";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { getSignInHref, isDid } from "@/lib/records/validate";
import { getActingAs } from "@/server/auth/acting-as";
import { getUser, SessionUnavailableError } from "@/server/auth/dal";
import { getMemberships } from "@/server/groups/memberships";
import { getActor } from "@/server/hypercerts/queries";
import { logError } from "@/server/telemetry/log";
import { createFallbackHandler } from "@/server/telemetry/soft-fail";

// Who may open a workspace: your own, or an organization's you belong to.
// One decision per request (getWorkspaceAccess), read twice:
//
// - The workspace layout shows what to do instead (sign in, sign in again,
//   "not one of your workspaces").
// - Every workspace page reads its account through getWorkspaceDid() and renders
//   nothing unless access is granted. A layout alone doesn't stop the pages
//   below it from rendering into the response (Next.js authentication
//   guide), so a page holding private data must never rely on it.
//
// Cheap to ask: the signed-in user and the memberships are cached per session
// (dal.ts, memberships.ts), so a workspace prefetches like any page.

type Access = "granted" | "signed-out" | "expired" | "not-member" | "unavailable";

const getWorkspaceAccess = cache(async (did: string): Promise<Access> => {
  const user = await getUser();
  if (!user) return "signed-out";
  if (did === user.did) return "granted";
  try {
    const memberships = await getMemberships();
    if (memberships === null) return "signed-out";
    if (memberships === "expired") return "expired";
    return memberships.some((m) => m.groupDid === did) ? "granted" : "not-member";
  } catch (err) {
    unstable_rethrow(err); // Next's own signals (prerendering, redirects) pass through
    if (!(err instanceof SessionUnavailableError))
      logError("[workspace] access failed", err, { did });
    return "unavailable";
  }
});

function parseDidParam(param: string): string {
  let did: string;
  try {
    did = decodeURIComponent(param);
  } catch {
    notFound();
  }
  if (!isDid(did)) notFound();
  return did;
}

/**
 * The workspace's account, from the URL, once access is granted; otherwise
 * null, and the page renders nothing (the layout says why).
 */
export async function getWorkspaceDid(params: Promise<{ actor: string }>): Promise<string | null> {
  const did = parseDidParam((await params).actor);
  return (await getWorkspaceAccess(did)) === "granted" ? did : null;
}

/** Whether the workspace is the signed-in account's own (not an organization's). */
export async function isOwnWorkspace(did: string): Promise<boolean> {
  return (await getUser())?.did === did;
}

export type OrganizationActingAsState =
  | { status: "signed-out" }
  | { status: "not-a-group" }
  | { status: "switch-required"; organization: SwitchIdentity }
  | { status: "ok"; callerDid: string };

/**
 * Checks whether the signed-in viewer is currently acting on behalf of
 * organization `did`, so organization-only workspace pages (Members, Activity
 * log) require switching into the organization before showing its roster.
 */
export async function requireActingAsOrganization(did: string): Promise<OrganizationActingAsState> {
  const user = await getUser();
  if (!user) return { status: "signed-out" };
  if (did === user.did) return { status: "not-a-group" };
  const actingAs = await getActingAs();
  if (actingAs !== did) {
    const organization = await getActor(did).catch(
      createFallbackHandler(null, "[workspace] failed to resolve organization name"),
    );
    return {
      status: "switch-required",
      organization: organization
        ? {
            did: organization.did,
            handle: organization.handle,
            displayName: organization.displayName,
            avatarUrl: organization.avatarUrl,
            isOrganization: organization.isOrganization,
          }
        : {
            did,
            handle: null,
            displayName: "this organization",
            avatarUrl: null,
            isOrganization: true,
          },
    };
  }
  return { status: "ok", callerDid: user.did };
}

/**
 * Why a workspace can't be opened, beside its page; nothing when it can. Each
 * page checks access itself and renders nothing without it, so the page's own
 * skeleton (with its real title) shows at once instead of waiting here.
 */
export async function WorkspaceAccessNotice({ params }: { params: Promise<{ actor: string }> }) {
  const did = parseDidParam((await params).actor);
  const here = getWorkspaceHref(did);
  switch (await getWorkspaceAccess(did)) {
    case "granted":
      return null;
    case "signed-out":
      return redirect(getSignInHref(here));
    case "expired":
      return (
        <SignInAgain path={here}>
          Your sign-in has expired. Sign in again to open this workspace.
        </SignInAgain>
      );
    case "not-member":
      return (
        <Text>
          This isn&apos;t one of your workspaces. You can open your own and those of the
          organizations you belong to.
        </Text>
      );
    case "unavailable":
      return (
        <Text tone="muted">
          This workspace can't be loaded right now. Please try again shortly.
        </Text>
      );
  }
}
