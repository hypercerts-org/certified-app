import type { l } from "@atproto/lex";
import { Skeleton, Text } from "@hypercerts-org/ui-react";
import { Users } from "lucide-react";
import type { Metadata } from "next";
import { redirect, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { skeletonSlots } from "@/components/cards";
import { Empty } from "@/components/empty";
import { NewGroupDialog } from "@/components/group-dialogs";
import { isOwnWorkspace, workspaceDid } from "@/components/workspace-access";
import { type WorkspaceGroupEntry, WorkspaceGroupsList } from "@/components/workspace-groups-list";
import { WorkspaceTitle } from "@/components/workspace-nav";
import { CERTIFIED_PDS_URL } from "@/lib/auth/config";
import { SessionUnavailableError } from "@/lib/auth/dal";
import { nameOf } from "@/lib/format";
import { logError } from "@/lib/log";
import { getGroupMembers, getMemberships } from "@/lib/memberships";
import { hydrateGroupMembers, ROLE_ORDER, toOrganizations } from "@/lib/organizations";
import { workspaceHref } from "@/lib/routes";

export const metadata: Metadata = { title: "Groups", robots: { index: false } };

const pdsDomain = () => new URL(CERTIFIED_PDS_URL).hostname;

async function NewGroupAction({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did || !(await isOwnWorkspace(did))) return null;
  return <NewGroupDialog pdsDomain={pdsDomain()} triggerVariant="primary" />;
}

async function WorkspaceGroups({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why

  const [own, memberships] = await Promise.all([
    isOwnWorkspace(did),
    getMemberships().catch((err) => {
      unstable_rethrow(err);
      if (!(err instanceof SessionUnavailableError)) {
        logError("[workspace/groups] groups list failed", err);
      }
      return null;
    }),
  ]);

  const isSelfGroup = Array.isArray(memberships) && memberships.some((m) => m.groupDid === did);
  if (!own || isSelfGroup) {
    redirect(`${workspaceHref(did)}/members`);
  }

  if (memberships === "expired") {
    return (
      <Empty
        icon={Users}
        title="Sign in again"
        description="Sign in again to view and manage your groups."
      />
    );
  }

  if (!Array.isArray(memberships)) {
    return (
      <Empty
        icon={Users}
        title="Groups unavailable"
        description="Your groups can't be loaded right now. Try reloading in a moment."
      />
    );
  }

  const organizations = await toOrganizations(memberships);
  const roleByDid = new Map<string, string>(memberships.map((m) => [m.groupDid, m.role]));
  const sorted = [...organizations].sort((a, b) => {
    const orderA = ROLE_ORDER[roleByDid.get(a.did) ?? ""] ?? 9;
    const orderB = ROLE_ORDER[roleByDid.get(b.did) ?? ""] ?? 9;
    if (orderA !== orderB) return orderA - orderB;
    return nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: "base" });
  });

  const entries: WorkspaceGroupEntry[] = await Promise.all(
    sorted.map(async (group) => {
      const rawMembers = await getGroupMembers(group.did as l.DidString).catch((err) => {
        unstable_rethrow(err);
        if (!(err instanceof SessionUnavailableError)) {
          logError("[workspace/groups] group members lookup failed", err, { groupDid: group.did });
        }
        return null;
      });
      const members = Array.isArray(rawMembers)
        ? await hydrateGroupMembers(rawMembers).catch((err) => {
            unstable_rethrow(err);
            logError("[workspace/groups] group members hydration failed", err, {
              groupDid: group.did,
            });
            return null;
          })
        : null;
      return { group, members };
    }),
  );

  return (
    <div className="stack">
      <Text tone="muted">Shared accounts you belong to and can act for on Certified.</Text>
      {entries.length === 0 ? (
        <Empty
          icon={Users}
          title="No groups yet"
          description="Create a shared group to collaborate on projects and manage an organization profile together, or ask a group's admin to add you."
        />
      ) : (
        <WorkspaceGroupsList entries={entries} />
      )}
    </div>
  );
}

function GroupsSkeleton() {
  return (
    <div className="workspace-groups-grid" aria-hidden>
      {skeletonSlots(4).map((slot) => (
        <div key={slot} className="workspace-group-card">
          <div className="workspace-group-card-body">
            <div className="skeleton-identity">
              <Skeleton variant="box" className="skeleton-person-avatar" />
              <Skeleton variant="text" lines={2} />
            </div>
          </div>
          <div className="workspace-group-card-foot">
            <Skeleton variant="line" className="skeleton-meta" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Workspace → Groups: all shared groups the user belongs to, with inline members and switching. */
export default function WorkspaceGroupsPage({ params }: PageProps<"/[actor]/workspace/groups">) {
  return (
    <>
      <div className="work-page-head">
        <WorkspaceTitle>Groups</WorkspaceTitle>
        <Suspense fallback={null}>
          <NewGroupAction params={params} />
        </Suspense>
      </div>
      <Suspense fallback={<GroupsSkeleton />}>
        <WorkspaceGroups params={params} />
      </Suspense>
    </>
  );
}
