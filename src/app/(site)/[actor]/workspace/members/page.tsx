import type { l } from "@atproto/lex";
import { Badge, Button, IdentityRow, Skeleton, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { cache, Suspense } from "react";
import { identityOf } from "@/components/actor";
import { skeletonSlots } from "@/components/cards";
import { Empty } from "@/components/empty";
import { AddMemberDialog, MemberActions } from "@/components/group-dialogs";
import { History, Users } from "@/components/icons";
import { SwitchToOrgAction } from "@/components/org-workspace-switch";
import { PhoneHeaderAction } from "@/components/phone-header-action";
import { requireActingAsOrganization, workspaceDid } from "@/components/workspace-access";
import { WorkspaceTitle } from "@/components/workspace-nav";
import { SessionUnavailableError } from "@/lib/auth/dal";
import { nameOf } from "@/lib/format";
import { logError } from "@/lib/log";
import { getGroupMembers } from "@/lib/memberships";
import { hydrateGroupMembers } from "@/lib/organizations";
import { actorHref, workspaceHref } from "@/lib/routes";

export const metadata: Metadata = { title: "Members", robots: { index: false } };

const loadMembersState = cache(async (did: string) => {
  try {
    const gate = await requireActingAsOrganization(did);
    if (gate.status !== "ok") return gate;
    const raw = await getGroupMembers(did as l.DidString);
    if (raw === null) return { status: "not-a-group" as const };
    if (raw === "expired") return { status: "expired" as const };
    const viewerRole = raw.find((member) => member.did === gate.callerDid)?.role ?? null;
    const members = await hydrateGroupMembers(raw);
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
  const did = await workspaceDid(params);
  if (!did) return null;
  const state = await loadMembersState(did);
  if (state.status !== "ok") return null;
  const isAdmin = state.viewerRole === "admin" || state.viewerRole === "owner";
  if (!isAdmin) return null;
  const href = `${workspaceHref(did)}/members/activity`;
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
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const state = await loadMembersState(did);
  if (state.status === "signed-out") return null;
  if (state.status === "switch-required") {
    const orgName = nameOf(state.organization);
    return (
      <Empty
        icon={Users}
        title={`Switch to ${orgName}`}
        description={`Act on behalf of ${orgName} to view and manage its members.`}
        action={
          <SwitchToOrgAction organization={state.organization} previousDid={state.previousDid} />
        }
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
          <ul className="divided settings-list">
            {members.map(({ actor, role, roleLabel }) => {
              const isSelf = actor.did === callerDid;
              const canChangeRole = isOwner && role !== "owner";
              const canRemove =
                !isSelf && role !== "owner" && (isOwner || (isAdmin && role === "member"));
              return (
                <li key={actor.did} className="settings-list-row">
                  <IdentityRow
                    {...identityOf(actor)}
                    href={actorHref(actor)}
                    secondary={actor.handle ? `@${actor.handle}` : undefined}
                  />
                  <div className="settings-inline-actions">
                    <Badge variant="neutral">{roleLabel}</Badge>
                    <MemberActions
                      groupDid={did}
                      memberDid={actor.did}
                      memberName={nameOf(actor)}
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
            <div className="members-footer-action">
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
    <div className="divided settings-list" aria-hidden>
      {skeletonSlots(4).map((slot) => (
        <div key={slot} className="settings-list-row">
          <div className="skeleton-identity">
            <Skeleton variant="circle" className="skeleton-person-avatar" />
            <Skeleton variant="text" lines={2} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A group workspace's members list and role management. */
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
