// Who may open which settings page, and what to show when they can't.

import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { Button, Text } from "@hypercerts-org/ui-react";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { cache, type ReactNode } from "react";
import { SignInAgain } from "@/components/accounts/sign-out-form";
import { PageHeader } from "@/components/ui/page-title";
import { getActorName } from "@/lib/format";
import { getActorHref, getGroupSettingsHref } from "@/lib/navigation/routes";
import { decodeOrNull, getSignInHref, isDid, isHandle } from "@/lib/records/validate";
import { CERTIFIED_PDS_URL } from "@/server/auth/config";
import { getUser, readOAuthSession, SessionUnavailableError, type User } from "@/server/auth/dal";
import { callOAuthPds } from "@/server/auth/elevated-session";
import { getDid, getHandle } from "@/server/external/identity";
import { getOwnershipTransferStatus, type OwnershipTransferStatus } from "@/server/groups/cgs";
import type { Membership } from "@/server/groups/cgs-members";
import { getGroupMembers, getMemberships } from "@/server/groups/memberships";
import { type GroupMemberRow, withActorCards } from "@/server/groups/organizations";
import { getActor } from "@/server/hypercerts/queries";
import { logError } from "@/server/telemetry/log";
import { SettingsRowsSkeleton, SettingsSection } from "./settings-frame";

export { type GroupMemberRow, SettingsRowsSkeleton };

export const ROLE_PHRASE: Record<string, string> = {
  owner: "You're the owner.",
  admin: "You're an admin.",
  member: "You're a member.",
};

const PDS_DOMAIN = () => new URL(CERTIFIED_PDS_URL).hostname;

function getCallResult<T>(
  promise: Promise<T>,
  label: string,
  meta?: Record<string, unknown>,
): Promise<{ ok: true; value: T } | { ok: false }> {
  return promise.then(
    (value) => ({ ok: true as const, value }),
    (err) => {
      unstable_rethrow(err);
      if (!(err instanceof SessionUnavailableError)) logError(label, err, meta);
      return { ok: false as const };
    },
  );
}

function redirectSelfGroup(did: string, path: string): never {
  const suffix = path === "/settings" ? "" : path.slice("/settings".length);
  const target =
    suffix === "/profile" || suffix === "/appearance"
      ? `${getGroupSettingsHref(did)}${suffix}`
      : getGroupSettingsHref(did);
  redirect(target);
}

type PersonalAccess =
  | { status: "ok"; user: User; session: OAuthSession; pdsDomain: string }
  | { status: "self-group"; did: string }
  | { status: "signed-out" }
  | { status: "expired" }
  | { status: "unavailable" };

/**
 * Lightweight layout gate for `/settings/*`: checks app session + cached
 * memberships without restoring OAuth tokens, so sidebar prefetches and
 * non-PDS tabs (`/settings/appearance`, `/settings/groups`) never pay an OAuth
 * restore or lock. Leaf pages that touch PDS/CGS call `requirePersonalSettings`.
 */
export const getPersonalSettingsLayoutAccess = cache(
  async (): Promise<
    { status: "ok"; user: User } | { status: "self-group"; did: string } | { status: "signed-out" }
  > => {
    const user = await getUser();
    if (!user) return { status: "signed-out" };
    const result = await getCallResult(getMemberships(), "[settings] memberships failed");
    const memberships = result.ok ? result.value : null;
    if (Array.isArray(memberships) && memberships.some((m) => m.groupDid === user.did)) {
      return { status: "self-group", did: user.did };
    }
    return { status: "ok", user };
  },
);

const getPersonalSettingsAccess = cache(async (): Promise<PersonalAccess> => {
  const user = await getUser();
  if (!user) return { status: "signed-out" };

  const [sessionResult, membershipsResult] = await Promise.all([
    getCallResult(readOAuthSession(), "[settings] session restore failed"),
    getCallResult(getMemberships(), "[settings] memberships failed"),
  ]);
  if (!sessionResult.ok) return { status: "unavailable" };
  const session = sessionResult.value;
  if (!session) return { status: "signed-out" };
  if (session === "expired") return { status: "expired" };

  const memberships = membershipsResult.ok ? membershipsResult.value : null;
  if (Array.isArray(memberships) && memberships.some((m) => m.groupDid === user.did)) {
    return { status: "self-group", did: user.did };
  }

  return { status: "ok", user, session, pdsDomain: PDS_DOMAIN() };
});

/**
 * Gate for `/settings/*` leaf pages that need a live OAuth session (PDS/CGS).
 * Redirects signed-out or self-owned-group callers; returns `{ ok: false, fallback }`
 * when the session is expired or temporarily unavailable.
 */
export async function requirePersonalSettings(
  path = "/settings",
): Promise<
  (Extract<PersonalAccess, { status: "ok" }> & { ok: true }) | { ok: false; fallback: ReactNode }
> {
  const access = await getPersonalSettingsAccess();
  if (access.status === "signed-out") redirect(getSignInHref(path));
  if (access.status === "self-group") redirectSelfGroup(access.did, path);
  if (access.status !== "ok") {
    return {
      ok: false,
      fallback: <SettingsAccessFallback kind={access.status} path={path} inline />,
    };
  }
  return { ...access, ok: true };
}

/**
 * Lightweight gate for `/settings/*` leaf pages that don't call PDS/CGS during
 * SSR (Appearance, Groups, Bluesky sync): avoids restoring OAuth tokens.
 */
export async function requirePersonalPage(path = "/settings") {
  const access = await getPersonalSettingsLayoutAccess();
  if (access.status === "signed-out") redirect(getSignInHref(path));
  if (access.status === "self-group") redirectSelfGroup(access.did, path);
  return { user: access.user, pdsDomain: PDS_DOMAIN() };
}

/**
 * Reads the signed-in account's verified handle and PDS session email (best-effort).
 * PDS-reported email is display-only here; treat it as unverified for automated email
 * delivery unless `emailConfirmed === true` and the PDS is trusted (`CERTIFIED_PDS_URL`).
 */
export const readPersonalAccountDetails = cache(async (session: OAuthSession, did: string) => {
  const [resolvedHandle, sessionInfo] = await Promise.all([
    getHandle(did),
    callOAuthPds(session, "com.atproto.server.getSession")
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as {
          handle?: string;
          email?: string;
          emailConfirmed?: boolean;
        };
      })
      .catch(() => null),
  ]);
  return {
    handle:
      (typeof sessionInfo?.handle === "string" && sessionInfo.handle) || resolvedHandle || null,
    email: typeof sessionInfo?.email === "string" ? sessionInfo.email : null,
    emailConfirmed: sessionInfo?.emailConfirmed === true,
  };
});

// ---------------------------------------------------------------------------
// Group Settings Access (`/[actor]/settings/*`)
// ---------------------------------------------------------------------------

export async function resolveGroupParam(rawParam: string, subpath = ""): Promise<l.DidString> {
  const decoded = decodeOrNull(rawParam);
  if (!decoded) notFound();
  if (isDid(decoded)) return decoded as l.DidString;
  if (!isHandle(decoded)) notFound();
  // Resolving a handle calls DNS, the handle's domain and the DID's directory,
  // and a failed lookup isn't cached: only for a signed-in visitor.
  if (!(await getUser())) redirect(getSignInHref(`/${decoded}/settings${subpath}`));
  const resolved = await getDid(decoded);
  if (!resolved || !isDid(resolved)) notFound();
  return resolved as l.DidString;
}

type GroupAccessDenied =
  | { status: "personal-account" }
  | { status: "signed-out"; groupDid: l.DidString }
  | { status: "expired"; groupDid: l.DidString }
  | { status: "not-member"; groupDid: l.DidString }
  | { status: "unavailable"; groupDid: l.DidString };

export type GroupAccess =
  | {
      status: "ok";
      groupDid: l.DidString;
      user: User;
      session: OAuthSession;
      membership: Membership;
      role: string;
      isOwner: boolean;
      isAdmin: boolean;
      isSelfOwned: boolean;
      pdsDomain: string;
    }
  | GroupAccessDenied;

function findGroupMembership(
  groupDid: l.DidString,
  user: User,
  membershipsResult:
    | { ok: true; value: Awaited<ReturnType<typeof getMemberships>> }
    | { ok: false },
):
  | {
      status: "ok";
      groupDid: l.DidString;
      user: User;
      membership: Membership;
      role: Membership["role"];
      isOwner: boolean;
      isAdmin: boolean;
      isSelfOwned: boolean;
    }
  | GroupAccessDenied {
  if (!membershipsResult.ok) return { status: "unavailable", groupDid };
  const memberships = membershipsResult.value;
  if (memberships === "expired") return { status: "expired", groupDid };

  const membership = Array.isArray(memberships)
    ? memberships.find((m) => m.groupDid === groupDid)
    : undefined;
  const isSelfOwned = groupDid === user.did;
  if (!membership) {
    return isSelfOwned ? { status: "personal-account" } : { status: "not-member", groupDid };
  }
  return {
    status: "ok",
    groupDid,
    user,
    membership,
    role: membership.role,
    isOwner: membership.role === "owner",
    isAdmin: membership.role === "owner" || membership.role === "admin",
    isSelfOwned,
  };
}

/**
 * Lightweight layout gate for `/[actor]/settings/*`: checks app session +
 * cached memberships without restoring OAuth tokens on sidebar prefetch.
 * Leaf pages that touch PDS/CGS call `requireGroupSettings`.
 */
export const groupSettingsLayoutAccess = cache(async (groupDid: l.DidString) => {
  const user = await getUser();
  if (!user) return { status: "signed-out" as const, groupDid };
  const membershipsResult = await getCallResult(
    getMemberships(),
    "[group-settings] memberships failed",
    { groupDid },
  );
  return findGroupMembership(groupDid, user, membershipsResult);
});

const groupSettingsAccess = cache(async (groupDid: l.DidString): Promise<GroupAccess> => {
  const user = await getUser();
  if (!user) return { status: "signed-out", groupDid };

  const [sessionResult, membershipsResult] = await Promise.all([
    getCallResult(readOAuthSession(), "[group-settings] session restore failed", { groupDid }),
    getCallResult(getMemberships(), "[group-settings] memberships failed", { groupDid }),
  ]);
  if (!sessionResult.ok) return { status: "unavailable", groupDid };
  const session = sessionResult.value;
  if (!session) return { status: "signed-out", groupDid };
  if (session === "expired") return { status: "expired", groupDid };

  const member = findGroupMembership(groupDid, user, membershipsResult);
  if (member.status !== "ok") return member;
  return { ...member, session, pdsDomain: PDS_DOMAIN() };
});

/** Gate for `/[actor]/settings/*` leaf pages that need a live OAuth session. */
export async function requireGroupSettings(
  params: Promise<{ actor: string }>,
  subpath = "",
): Promise<
  (Extract<GroupAccess, { status: "ok" }> & { ok: true }) | { ok: false; fallback: ReactNode }
> {
  const groupDid = await resolveGroupParam((await params).actor, subpath);
  const path = `${getGroupSettingsHref(groupDid)}${subpath}`;
  const access = await groupSettingsAccess(groupDid);
  if (access.status === "signed-out") redirect(getSignInHref(path));
  if (access.status === "personal-account") redirect("/settings");
  if (access.status !== "ok") {
    return {
      ok: false,
      fallback: (
        <SettingsAccessFallback kind={access.status} path={path} groupDid={groupDid} inline />
      ),
    };
  }
  return { ...access, ok: true };
}

/**
 * Lightweight gate for `/[actor]/settings/*` leaf pages that don't need a live
 * OAuth session during SSR (Appearance, Bluesky sync).
 */
export async function requireGroupPage(params: Promise<{ actor: string }>, subpath = "") {
  const groupDid = await resolveGroupParam((await params).actor, subpath);
  const path = `${getGroupSettingsHref(groupDid)}${subpath}`;
  const access = await groupSettingsLayoutAccess(groupDid);
  if (access.status === "signed-out") redirect(getSignInHref(path));
  if (access.status === "personal-account") redirect("/settings");
  if (access.status !== "ok") {
    return {
      ok: false as const,
      fallback: (
        <SettingsAccessFallback kind={access.status} path={path} groupDid={groupDid} inline />
      ),
    };
  }
  return { ...access, ok: true as const };
}

/** Group display name, handle, and actor detail, cached per request. */
export const loadGroupIdentity = cache(async (groupDid: l.DidString) => {
  const actor = await getActor(groupDid).catch(() => null);
  const handle = actor?.handle ?? null;
  const name = actor ? getActorName(actor) : groupDid;
  return { name, handle, actor };
});

/** Group members with resolved actor cards, sorted Owner → Admin → Member. */
export const loadGroupMembers = cache(async (groupDid: l.DidString): Promise<GroupMemberRow[]> => {
  const raw = await getGroupMembers(groupDid).catch((err) => {
    unstable_rethrow(err);
    logError("[group-settings] members failed", err, { groupDid });
    return null;
  });
  return withActorCards(Array.isArray(raw) ? raw : []);
});

/** Pending ownership transfer status for `groupDid`, cached per request. */
export const loadOwnershipTransfer = cache(
  async (session: OAuthSession, groupDid: l.DidString): Promise<OwnershipTransferStatus | null> =>
    getOwnershipTransferStatus(session, groupDid).catch(() => null),
);

/** Shared fallback view for expired, unavailable, or non-member states in settings layouts/pages. */
export function SettingsAccessFallback({
  kind,
  path,
  groupDid,
  inline = false,
}: {
  kind: "expired" | "unavailable" | "not-member";
  path: string;
  groupDid?: string;
  inline?: boolean;
}) {
  const body =
    kind === "expired" ? (
      <SignInAgain path={path}>
        Your sign-in has expired. Sign in again to open settings.
      </SignInAgain>
    ) : kind === "not-member" && groupDid ? (
      <Text tone="muted">
        You don&apos;t belong to this organization, so you can&apos;t view or change its settings.
      </Text>
    ) : (
      <Text tone="muted">Settings can&apos;t be loaded right now. Please try again shortly.</Text>
    );

  if (inline) return <SettingsSection>{body}</SettingsSection>;

  return (
    <div className="page">
      {kind === "not-member" && groupDid ? (
        <PageHeader
          title="Organization settings"
          description="Organization settings are open to this organization's members."
          compactOnPhone
          actions={
            <Button href={getActorHref(groupDid)} variant="secondary" size="sm">
              View profile
            </Button>
          }
        />
      ) : (
        <PageHeader title={groupDid ? "Organization settings" : "Settings"} compactOnPhone />
      )}
      {body}
    </div>
  );
}
