// /[actor]/workspace/members: a group workspace's members list and role
// management.

import { Badge, Button, IdentityRow, Skeleton, Text } from "@hypercerts-org/ui-react";
import { History, Users } from "@hypercerts-org/ui-react/icons";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { cache, Suspense } from "react";
import { toIdentityProps } from "@/components/accounts/actor";
import { SwitchToOrganizationAction } from "@/components/accounts/organization-workspace-switch";
import { PhoneHeaderAction } from "@/components/layout/phone-header-action";
import { getSkeletonKeys } from "@/components/records/cards";
import { Empty } from "@/components/ui/empty";
import { AddMemberDialog, MemberActions } from "@/components/workspace/group-dialogs";
import {
  getWorkspaceDid,
  requireActingAsOrganization,
} from "@/components/workspace/workspace-access";
import { WorkspaceTitle } from "@/components/workspace/workspace-nav";
import { getActorName } from "@/lib/format";
import { getActorHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { SessionUnavailableError } from "@/server/auth/dal";
import { getGroupMembers } from "@/server/groups/memberships";
import { withActorCards } from "@/server/groups/organizations";
import { logError } from "@/server/telemetry/log";

export const metadata: Metadata = { title: "Members", robots: { index: false } };

const loadMembersState = cache(async (did: Did) => {
  try {
    const gate = await requireActingAsOrganization(did);
    if (gate.status !== "ok") return gate;
    const raw = await getGroupMembers(did);
    if (raw === null) return { status: "not-a-group" as const };
    if (raw === "expired") return { status: "expired" as const };
    const viewerRole = raw.find((member) => member.did === gate.callerDid)?.role ?? null;
    const members = await withActorCards(raw);
    return {
      status: "ok" as const,
      callerDid: gate.callerDid,
      viewerRole,
      members,
    };
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[workspace/members] failed to load group members", err, { did });
    }
    return { status: "unavailable" as const };
  }
});

async function ActivityLogAction({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null;
  const state = await loadMembersState(did);
  if (state.status !== "ok") return null;
  const isAdmin = state.viewerRole === "admin" || state.viewerRole === "owner";
  if (!isAdmin) return null;
  const href = `${getWorkspaceHref(did)}/members/activity`;
  return (
    <>
      <Button href={href} variant="secondary" size="sm" className="desktop-only">
        <History size={15} aria-hidden />
        Activity log
      </Button>
      <PhoneHeaderAction>
        <Button href={href} variant="secondary" size="sm">
          <History size={15} aria-hidden />
          Activity log
        </Button>
      </PhoneHeaderAction>
    </>
  );
}

async function MembersContent({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const state = await loadMembersState(did);
  if (state.status === "signed-out") return null;
  if (state.status === "switch-required") {
    const organizationName = getActorName(state.organization);
    return (
      <Empty
        icon={Users}
        title={`Switch to ${organizationName}`}
        description={`Act on behalf of ${organizationName} to view and manage its members.`}
        action={<SwitchToOrganizationAction organization={state.organization} />}
      />
    );
  }
  if (state.status === "not-a-group") {
    return (
      <Empty
        icon={Users}
        title="No organization members"
        description="Members are only available on organization workspaces."
      />
    );
  }
  if (state.status === "expired") {
    return (
      <Empty
        icon={Users}
        title="Sign in again"
        description="Sign in again to view and manage this organization's members."
      />
    );
  }
  if (state.status === "unavailable") {
    return (
      <Empty
        icon={Users}
        title="Members unavailable"
        description="This organization's members can't be loaded right now. Please try again."
      />
    );
  }

  const { callerDid, viewerRole, members } = state;
  const isOwner = viewerRole === "owner";
  const isAdmin = isOwner || viewerRole === "admin";

  return (
    <div className="stack">
      <Text tone="muted">
        {isOwner
          ? "Add members, change roles, and remove admins and members."
          : isAdmin
            ? "Add and remove members. Only the owner changes roles."
            : "The owner and admins manage who belongs to this organization."}
      </Text>
      {members.length === 0 ? (
        <Empty
          icon={Users}
          title="No members yet"
          description="Add people to collaborate under this organization."
          action={isAdmin ? <AddMemberDialog groupDid={did} triggerVariant="primary" /> : undefined}
        />
      ) : (
        <>
          <ul className="divide-y divide-line">
            {members.map(({ actor, role, roleLabel }) => {
              const isSelf = actor.did === callerDid;
              const canChangeRole = isOwner && role !== "owner";
              const canRemove =
                !isSelf && role !== "owner" && (isOwner || (isAdmin && role === "member"));
              return (
                <li
                  key={actor.did}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <IdentityRow
                    {...toIdentityProps(actor)}
                    href={getActorHref(actor)}
                    secondary={actor.handle ? `@${actor.handle}` : undefined}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="neutral">{roleLabel}</Badge>
                    <MemberActions
                      groupDid={did}
                      memberDid={actor.did}
                      memberName={getActorName(actor)}
                      role={role}
                      canChangeRole={canChangeRole}
                      canRemove={canRemove}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          {isAdmin && (
            <div className="flex pt-2">
              <AddMemberDialog groupDid={did} triggerVariant="primary" />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MembersSkeleton() {
  return (
    <div className="divide-y divide-line" aria-hidden>
      {getSkeletonKeys(4).map((slot) => (
        <div
          key={slot}
          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
        >
          <div className="skeleton-identity">
            <Skeleton variant="circle" className="skeleton-person-avatar" />
            <Skeleton variant="text" lines={2} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function MembersPage({ params }: PageProps<"/[actor]/workspace/members">) {
  return (
    <>
      <div className="work-page-head">
        <WorkspaceTitle>Members</WorkspaceTitle>
        <Suspense fallback={null}>
          <ActivityLogAction params={params} />
        </Suspense>
      </div>
      <Suspense fallback={<MembersSkeleton />}>
        <MembersContent params={params} />
      </Suspense>
    </>
  );
}
