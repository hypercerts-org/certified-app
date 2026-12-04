import type { l } from "@atproto/lex";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { isOwnWorkspace, workspaceDid } from "@/components/workspace-access";
import { WorkspaceMemberships } from "@/components/workspace-memberships";
import {
  GroupMembersSection,
  OrganizationsSection,
  OrganizationsSkeleton,
  OverviewSkeleton,
  WorkspaceOverview,
} from "@/components/workspace-overview";
import { CERTIFIED_PDS_URL } from "@/lib/auth/config";
import { getUser, SessionUnavailableError } from "@/lib/auth/dal";
import { logError } from "@/lib/log";
import { getGroupMembers, getMemberships } from "@/lib/memberships";
import { hydrateGroupMembers, toOrganizations } from "@/lib/organizations";

export const metadata: Metadata = { title: "Workspace", robots: { index: false } };

/**
 * Your organizations, from your memberships, remembered per session
 * (memberships.ts). Memberships that can't be read are said to be so, not
 * shown as "none".
 */
async function YourOrganizations() {
  const pdsDomain = new URL(CERTIFIED_PDS_URL).hostname;
  let memberships: Awaited<ReturnType<typeof getMemberships>>;
  try {
    memberships = await getMemberships();
  } catch (err) {
    unstable_rethrow(err); // Next's own signals (prerendering, redirects) pass through
    if (!(err instanceof SessionUnavailableError)) logError("[workspace] memberships failed", err);
    return <OrganizationsSection organizations="unavailable" pdsDomain={pdsDomain} />;
  }
  if (memberships === "expired") {
    return <OrganizationsSection organizations="expired" pdsDomain={pdsDomain} />;
  }
  return (
    <OrganizationsSection
      organizations={await toOrganizations(memberships ?? [])}
      pdsDomain={pdsDomain}
    />
  );
}

/** An organization's members from CGS (cached per session/Valkey), with admin/owner controls. */
async function GroupMembers({ did }: { did: string }) {
  try {
    const user = await getUser();
    if (!user) return null;
    const raw = await getGroupMembers(did as l.DidString);
    if (!raw) return null;
    if (raw === "expired") {
      return <GroupMembersSection groupDid={did} members="expired" viewerRole={null} />;
    }
    const viewerRole = raw.find((member) => member.did === user.did)?.role ?? null;
    const members = await hydrateGroupMembers(raw);
    return (
      <GroupMembersSection
        groupDid={did}
        callerDid={user.did}
        members={members}
        viewerRole={viewerRole}
      />
    );
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[workspace] group members failed", err, { did });
    }
    return <GroupMembersSection groupDid={did} members="unavailable" viewerRole={null} />;
  }
}

async function Overview({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const own = await isOwnWorkspace(did);
  return (
    <WorkspaceOverview
      did={did}
      memberships={
        own ? (
          <Suspense fallback={null}>
            <WorkspaceMemberships did={did} />
          </Suspense>
        ) : undefined
      }
      organizations={
        <Suspense fallback={<OrganizationsSkeleton />}>
          {own ? <YourOrganizations /> : <GroupMembers did={did} />}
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
