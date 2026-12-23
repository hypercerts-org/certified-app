import type { l } from "@atproto/lex";
import { Button } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { redirect, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { Plus, Users } from "@/components/icons";
import { PhoneHeaderAction } from "@/components/layout/phone-header-action";
import { SECTION_ACTION } from "@/components/ui/button-roles";
import { Empty } from "@/components/ui/empty";
import { isOwnWorkspace, workspaceDid } from "@/components/workspace/workspace-access";
import {
  type WorkspaceGroupEntry,
  WorkspaceGroupsList,
  WorkspaceGroupsListSkeleton,
} from "@/components/workspace/workspace-groups-list";
import { WorkspaceTitle } from "@/components/workspace/workspace-nav";
import { nameOf } from "@/lib/format";
import { workspaceHref } from "@/lib/navigation/routes";
import { SessionUnavailableError } from "@/server/auth/dal";
// upstream: cgs-groups-with-members
import { getGroupMembers, getMemberships } from "@/server/groups/memberships";
import { hydrateGroupMembers, ROLE_ORDER, toOrganizations } from "@/server/groups/organizations";
import { getActorCards } from "@/server/hypercerts/queries";
import { logError } from "@/server/telemetry/log";

export const metadata: Metadata = { title: "Organizations", robots: { index: false } };

async function NewGroupAction({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did || !(await isOwnWorkspace(did))) return null;
  const href = `${workspaceHref(did)}/groups/new`;
  return (
    <>
      <Button {...SECTION_ACTION} href={href} className="desktop-only">
        <Plus size={16} aria-hidden />
        New organization
      </Button>
      <PhoneHeaderAction>
        <Button {...SECTION_ACTION} href={href} aria-label="New organization">
          <Plus size={16} aria-hidden />
          New
        </Button>
      </PhoneHeaderAction>
    </>
  );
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
        description="Sign in again to view and manage your organizations."
      />
    );
  }

  if (!Array.isArray(memberships)) {
    return (
      <Empty
        icon={Users}
        title="Organizations unavailable"
        description="Your organizations can't be loaded right now. Try reloading in a moment."
      />
    );
  }

  const [organizations, rawMembersList] = await Promise.all([
    toOrganizations(memberships),
    Promise.all(
      memberships.map(async (m) => {
        const raw = await getGroupMembers(m.groupDid as l.DidString).catch((err) => {
          unstable_rethrow(err);
          if (!(err instanceof SessionUnavailableError)) {
            logError("[workspace/groups] group members lookup failed", err, {
              groupDid: m.groupDid,
            });
          }
          return null;
        });
        return [m.groupDid as string, Array.isArray(raw) ? raw : null] as const;
      }),
    ),
  ]);
  const rawMembersByGroup = new Map(rawMembersList);
  const allMemberDids = [
    ...new Set(rawMembersList.flatMap(([, raw]) => (raw ? raw.map((member) => member.did) : []))),
  ];
  const memberCards =
    allMemberDids.length > 0
      ? new Map(
          (
            await getActorCards(allMemberDids).catch((err) => {
              unstable_rethrow(err);
              logError("[workspace/groups] group members hydration failed", err, {
                count: allMemberDids.length,
              });
              return [];
            })
          ).map((card) => [card.did, card]),
        )
      : new Map();

  const roleByDid = new Map<string, string>(memberships.map((m) => [m.groupDid, m.role]));
  const sorted = [...organizations].sort((a, b) => {
    const orderA = ROLE_ORDER[roleByDid.get(a.did) ?? ""] ?? 9;
    const orderB = ROLE_ORDER[roleByDid.get(b.did) ?? ""] ?? 9;
    if (orderA !== orderB) return orderA - orderB;
    return nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: "base" });
  });

  const entries: WorkspaceGroupEntry[] = await Promise.all(
    sorted.map(async (group) => {
      const rawMembers = rawMembersByGroup.get(group.did) ?? null;
      const members = rawMembers ? await hydrateGroupMembers(rawMembers, memberCards) : null;
      return { group, members };
    }),
  );

  return (
    <div className="stack">
      {entries.length === 0 ? (
        <Empty
          icon={Users}
          title="No organizations yet"
          description="Create an organization account to collaborate on projects and manage a shared profile together, or ask an admin to add you."
        />
      ) : (
        <WorkspaceGroupsList entries={entries} />
      )}
    </div>
  );
}

/** Workspace → Organizations: all shared organizations the user belongs to, with inline members and switching. */
export default function WorkspaceGroupsPage({ params }: PageProps<"/[actor]/workspace/groups">) {
  return (
    <>
      <div className="work-page-head">
        <WorkspaceTitle>Organizations</WorkspaceTitle>
        <Suspense fallback={null}>
          <NewGroupAction params={params} />
        </Suspense>
      </div>
      <Suspense fallback={<WorkspaceGroupsListSkeleton />}>
        <WorkspaceGroups params={params} />
      </Suspense>
    </>
  );
}
