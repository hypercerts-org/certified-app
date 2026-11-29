import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { Button, Text } from "@hypercerts-org/ui-react";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { cache, type ReactNode } from "react";
import { actorHref } from "@/components/cards";
import { PageHeader } from "@/components/page-title";
import { SignInAgain } from "@/components/sign-out-form";
import { CERTIFIED_PDS_URL } from "@/lib/auth/config";
import { getUser, readOAuthSession, SessionUnavailableError, type User } from "@/lib/auth/dal";
import { callOAuthPds } from "@/lib/auth/elevated-session";
import {
  getOwnershipTransferStatus,
  type Membership,
  type OwnershipTransferStatus,
} from "@/lib/cgs";
import { getActor } from "@/lib/hypercerts/queries";
import { nameOf } from "@/lib/hypercerts/views";
import { getDid, getHandle } from "@/lib/identity";
import { logError } from "@/lib/log";
import { getGroupMembers, getMemberships } from "@/lib/memberships";
import {
  type GroupMemberRow,
  hydrateGroupMembers,
  ROLE_LABEL,
  ROLE_ORDER,
} from "@/lib/organizations";
import { groupSettingsHref } from "@/lib/routes";
import { isDid, signInHref } from "@/lib/validate";
import { SettingsRowsSkeleton, SettingsSection } from "./settings-frame";

export { type GroupMemberRow, ROLE_LABEL, ROLE_ORDER };

export const ROLE_PHRASE: Record<string, string> = {
  owner: "You're the owner.",
  admin: "You're an admin.",
  member: "You're a member.",
};

export type PersonalAccess =
  | {
      status: "ok";
      user: User;
      session: OAuthSession;
      pdsDomain: string;
    }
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
export const personalSettingsLayoutAccess = cache(
  async (): Promise<
    { status: "ok"; user: User } | { status: "self-group"; did: string } | { status: "signed-out" }
  > => {
    const user = await getUser();
    if (!user) return { status: "signed-out" };
    const memberships = await getMemberships().catch((err) => {
      unstable_rethrow(err);
      if (!(err instanceof SessionUnavailableError)) {
        logError("[settings] memberships failed", err);
      }
      return null;
    });
    if (Array.isArray(memberships) && memberships.some((m) => m.groupDid === user.did)) {
      return { status: "self-group", did: user.did };
    }
    return { status: "ok", user };
  },
);

/**
 * Access decision for `/settings/*`, cached per request so layout and leaf
 * pages share one check. If the signed-in account is itself a CGS group,
 * returns `self-group` so callers redirect to `/{did}/settings`.
 */
export const personalSettingsAccess = cache(async (): Promise<PersonalAccess> => {
  const user = await getUser();
  if (!user) return { status: "signed-out" };

  const [sessionResult, memberships] = await Promise.all([
    readOAuthSession().then(
      (value) => ({ ok: true as const, value }),
      (err) => {
        unstable_rethrow(err);
        if (!(err instanceof SessionUnavailableError)) {
          logError("[settings] session restore failed", err);
        }
        return { ok: false as const };
      },
    ),
    getMemberships().catch((err) => {
      unstable_rethrow(err);
      if (!(err instanceof SessionUnavailableError)) {
        logError("[settings] memberships failed", err);
      }
      return null;
    }),
  ]);
  if (!sessionResult.ok) return { status: "unavailable" };
  const session = sessionResult.value;
  if (!session) return { status: "signed-out" };
  if (session === "expired") return { status: "expired" };

  if (Array.isArray(memberships) && memberships.some((m) => m.groupDid === user.did)) {
    return { status: "self-group", did: user.did };
  }

  return {
    status: "ok",
    user,
    session,
    pdsDomain: new URL(CERTIFIED_PDS_URL).hostname,
  };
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
  const access = await personalSettingsAccess();
  if (access.status === "signed-out") redirect(signInHref(path));
  if (access.status === "self-group") {
    const suffix = path === "/settings" ? "" : path.slice("/settings".length);
    const groupTarget =
      suffix === "/profile" || suffix === "/appearance" || suffix === "/bluesky-sync"
        ? `${groupSettingsHref(access.did)}${suffix}`
        : groupSettingsHref(access.did);
    redirect(groupTarget);
  }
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
  const access = await personalSettingsLayoutAccess();
  if (access.status === "signed-out") redirect(signInHref(path));
  if (access.status === "self-group") {
    const suffix = path === "/settings" ? "" : path.slice("/settings".length);
    const groupTarget =
      suffix === "/profile" || suffix === "/appearance" || suffix === "/bluesky-sync"
        ? `${groupSettingsHref(access.did)}${suffix}`
        : groupSettingsHref(access.did);
    redirect(groupTarget);
  }
  return { user: access.user, pdsDomain: new URL(CERTIFIED_PDS_URL).hostname };
}

/** Reads the signed-in account's verified handle and PDS session email (best-effort). */
export const readPersonalAccountDetails = cache(async (session: OAuthSession, did: string) => {
  const [resolvedHandle, sessionInfo] = await Promise.all([
    getHandle(did),
    callOAuthPds(session, "com.atproto.server.getSession")
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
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
    emailConfirmed: sessionInfo?.emailConfirmed ?? true,
  };
});

// ---------------------------------------------------------------------------
// Group Settings Access (`/[actor]/settings/*`)
// ---------------------------------------------------------------------------

export async function resolveGroupParam(rawParam: string): Promise<l.DidString> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawParam);
  } catch {
    notFound();
  }
  if (isDid(decoded)) return decoded as l.DidString;
  const resolved = await getDid(decoded);
  if (!resolved || !isDid(resolved)) notFound();
  return resolved as l.DidString;
}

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
  | { status: "personal-account" }
  | { status: "signed-out"; groupDid: l.DidString }
  | { status: "expired"; groupDid: l.DidString }
  | { status: "not-member"; groupDid: l.DidString }
  | { status: "unavailable"; groupDid: l.DidString };

/**
 * Lightweight layout gate for `/[actor]/settings/*`: checks app session +
 * cached memberships without restoring OAuth tokens on sidebar prefetch.
 * Leaf pages that touch PDS/CGS call `requireGroupSettings`.
 */
export const groupSettingsLayoutAccess = cache(
  async (
    groupDid: l.DidString,
  ): Promise<
    | {
        status: "ok";
        groupDid: l.DidString;
        user: User;
        role: Membership["role"];
        isAdmin: boolean;
        isSelfOwned: boolean;
      }
    | { status: "personal-account" }
    | { status: "signed-out"; groupDid: l.DidString }
    | { status: "expired"; groupDid: l.DidString }
    | { status: "not-member"; groupDid: l.DidString }
    | { status: "unavailable"; groupDid: l.DidString }
  > => {
    const user = await getUser();
    if (!user) return { status: "signed-out", groupDid };
    let memberships: Awaited<ReturnType<typeof getMemberships>>;
    try {
      memberships = await getMemberships();
    } catch (err) {
      unstable_rethrow(err);
      if (!(err instanceof SessionUnavailableError)) {
        logError("[group-settings] memberships failed", err, { groupDid });
      }
      return { status: "unavailable", groupDid };
    }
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
      role: membership.role,
      isAdmin: membership.role === "owner" || membership.role === "admin",
      isSelfOwned,
    };
  },
);

/**
 * Access decision for `/[actor]/settings/*`, cached per request so the layout
 * and every sub-page share one membership/session check.
 */
export const groupSettingsAccess = cache(async (groupDid: l.DidString): Promise<GroupAccess> => {
  const user = await getUser();
  if (!user) return { status: "signed-out", groupDid };

  const [sessionResult, membershipsResult] = await Promise.all([
    readOAuthSession().then(
      (value) => ({ ok: true as const, value }),
      (err) => {
        unstable_rethrow(err);
        if (!(err instanceof SessionUnavailableError)) {
          logError("[group-settings] session restore failed", err, { groupDid });
        }
        return { ok: false as const };
      },
    ),
    getMemberships().then(
      (value) => ({ ok: true as const, value }),
      (err) => {
        unstable_rethrow(err);
        if (!(err instanceof SessionUnavailableError)) {
          logError("[group-settings] memberships failed", err, { groupDid });
        }
        return { ok: false as const };
      },
    ),
  ]);
  if (!sessionResult.ok) return { status: "unavailable", groupDid };
  const session = sessionResult.value;
  if (!session) return { status: "signed-out", groupDid };
  if (session === "expired") return { status: "expired", groupDid };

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
    session,
    membership,
    role: membership.role,
    isOwner: membership.role === "owner",
    isAdmin: membership.role === "owner" || membership.role === "admin",
    isSelfOwned,
    pdsDomain: new URL(CERTIFIED_PDS_URL).hostname,
  };
});

/**
 * Gate for `/[actor]/settings/*` leaf pages that need a live OAuth session.
 */
export async function requireGroupSettings(
  params: Promise<{ actor: string }>,
  subpath = "",
): Promise<
  (Extract<GroupAccess, { status: "ok" }> & { ok: true }) | { ok: false; fallback: ReactNode }
> {
  const groupDid = await resolveGroupParam((await params).actor);
  const path = `${groupSettingsHref(groupDid)}${subpath}`;
  const access = await groupSettingsAccess(groupDid);
  if (access.status === "signed-out") redirect(signInHref(path));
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
  const groupDid = await resolveGroupParam((await params).actor);
  const path = `${groupSettingsHref(groupDid)}${subpath}`;
  const access = await groupSettingsLayoutAccess(groupDid);
  if (access.status === "signed-out") redirect(signInHref(path));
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
  const name = actor ? nameOf(actor) : groupDid;
  return { name, handle, actor };
});

/** Group members with resolved actor cards, sorted Owner → Admin → Member. */
export const loadGroupMembers = cache(async (groupDid: l.DidString): Promise<GroupMemberRow[]> => {
  const raw = await getGroupMembers(groupDid).catch((err) => {
    unstable_rethrow(err);
    logError("[group-settings] members failed", err, { groupDid });
    return null;
  });
  return hydrateGroupMembers(Array.isArray(raw) ? raw : []);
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
  const title = groupDid ? "Group settings" : "Settings";
  if (inline) {
    if (kind === "expired") {
      return (
        <SettingsSection>
          <SignInAgain path={path}>
            Your sign-in has expired. Sign in again to open settings.
          </SignInAgain>
        </SettingsSection>
      );
    }
    if (kind === "not-member" && groupDid) {
      return (
        <SettingsSection>
          <Text tone="muted">
            You don&apos;t belong to this group, so you can&apos;t view or change its settings.
          </Text>
        </SettingsSection>
      );
    }
    return (
      <SettingsSection>
        <Text tone="muted">Settings can&apos;t be loaded right now. Please try again shortly.</Text>
      </SettingsSection>
    );
  }
  if (kind === "expired") {
    return (
      <div className="page">
        <PageHeader title={title} />
        <SignInAgain path={path}>
          Your sign-in has expired. Sign in again to open settings.
        </SignInAgain>
      </div>
    );
  }
  if (kind === "not-member" && groupDid) {
    return (
      <div className="page">
        <PageHeader
          title="Group settings"
          description="Group settings are open to this group's members."
          actions={
            <Button href={actorHref(groupDid)} variant="secondary" size="sm">
              View profile
            </Button>
          }
        />
        <Text tone="muted">
          You don&apos;t belong to this group, so you can&apos;t view or change its settings.
        </Text>
      </div>
    );
  }
  return (
    <div className="page">
      <PageHeader title={title} />
      <Text tone="muted">Settings can&apos;t be loaded right now. Please try again shortly.</Text>
    </div>
  );
}

export { SettingsRowsSkeleton };
