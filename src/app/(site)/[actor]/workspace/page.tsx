// /[actor]/workspace: the workspace's Overview.

import type { l } from "@atproto/lex";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { getWorkspaceDid, isOwnWorkspace } from "@/components/workspace/workspace-access";
import {
  GroupMembersSection,
  OrganizationsSection,
  OrganizationsSkeleton,
  OverviewSkeleton,
  WorkspaceOverview,
} from "@/components/workspace/workspace-overview";
import type { Did } from "@/lib/records/identifiers";
import { getUser, SessionUnavailableError } from "@/server/auth/dal";
import { getGroupMembers, getMemberships } from "@/server/groups/memberships";
import { getOrganizations, withActorCards } from "@/server/groups/organizations";
import { logError } from "@/server/telemetry/log";

export const metadata: Metadata = { title: "Workspace", robots: { index: false } };

/**
 * Your organizations, from your memberships, remembered per session
 * (memberships.ts). Memberships that can't be read are said to be so, not
 * shown as "none".
 */
async function YourOrganizations({ did }: { did: Did }) {
  let memberships: Awaited<ReturnType<typeof getMemberships>>;
  try {
    memberships = await getMemberships();
  } catch (err) {
    unstable_rethrow(err); // Next's own signals (prerendering, redirects) pass through
    if (!(err instanceof SessionUnavailableError)) logError("[workspace] memberships failed", err);
    return <OrganizationsSection did={did} organizations="unavailable" />;
  }
  if (memberships === "expired") {
    return <OrganizationsSection did={did} organizations="expired" />;
  }
  return (
    <OrganizationsSection did={did} organizations={await getOrganizations(memberships ?? [])} />
  );
}

/** An organization's members from CGS (cached per session/Valkey). */
async function GroupMembers({ did }: { did: Did }) {
  try {
    const user = await getUser();
    if (!user) return null;
    const raw = await getGroupMembers(did);
    if (!raw) return null;
    if (raw === "expired") {
      return <GroupMembersSection groupDid={did} members="expired" />;
    }
    const members = await withActorCards(raw);
    return <GroupMembersSection groupDid={did} members={members} />;
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[workspace] group members failed", err, { did });
    }
    return <GroupMembersSection groupDid={did} members="unavailable" />;
  }
}

async function Overview({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const own = await isOwnWorkspace(did);
  return (
    <WorkspaceOverview
      did={did}
      own={own}
      organizations={
        <Suspense fallback={<OrganizationsSkeleton />}>
          {own ? <YourOrganizations did={did} /> : <GroupMembers did={did} />}
        </Suspense>
      }
    />
  );
}

export default function WorkspacePage({ params }: PageProps<"/[actor]/workspace">) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview params={params} />
    </Suspense>
  );
}
