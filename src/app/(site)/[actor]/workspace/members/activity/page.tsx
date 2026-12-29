// /[actor]/workspace/members/activity: a group workspace's CGS audit log,
// linked from Members.

import type { l } from "@atproto/lex";
import { Banner, Skeleton, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { SwitchToOrganizationAction } from "@/components/accounts/organization-workspace-switch";
import { SignInAgain } from "@/components/accounts/sign-out-form";
import { History, Lock } from "@/components/icons";
import { getSkeletonKeys } from "@/components/records/cards";
import { GroupAuditLogSection } from "@/components/settings/group-sections";
import { SettingsSection } from "@/components/settings/settings-frame";
import { BackLink } from "@/components/ui/back-link";
import { Empty } from "@/components/ui/empty";
import {
  getWorkspaceDid,
  requireActingAsOrganization,
} from "@/components/workspace/workspace-access";
import { WorkspaceTitle } from "@/components/workspace/workspace-nav";
import { getActorName } from "@/lib/format";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { readOAuthSession, SessionUnavailableError } from "@/server/auth/dal";
import { fetchGroupAuditLog } from "@/server/groups/cgs";
import { getGroupMembers } from "@/server/groups/memberships";
import { type AuditEntryView, withActorNames } from "@/server/groups/organizations";
import { logError } from "@/server/telemetry/log";

export const metadata: Metadata = { title: "Activity log", robots: { index: false } };

async function ActivityLogHeader({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  const fallbackHref = did ? `${getWorkspaceHref(did)}/members` : "/workspace";
  return (
    <div className="activity-log-head">
      <BackLink fallbackHref={fallbackHref} label="Back" />
      <WorkspaceTitle>Activity log</WorkspaceTitle>
    </div>
  );
}

async function ActivityLogContent({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why

  const gate = await requireActingAsOrganization(did);
  if (gate.status === "signed-out") return null;
  if (gate.status === "not-a-group") {
    return (
      <Empty
        icon={History}
        title="No activity log"
        description="Activity logs are only available on organization workspaces."
      />
    );
  }
  if (gate.status === "switch-required") {
    const organizationName = getActorName(gate.organization);
    return (
      <Empty
        icon={History}
        title={`Switch to ${organizationName}`}
        description={`Act on behalf of ${organizationName} to view its activity log.`}
        action={<SwitchToOrganizationAction organization={gate.organization} />}
      />
    );
  }

  let rawMembers: Awaited<ReturnType<typeof getGroupMembers>>;
  try {
    rawMembers = await getGroupMembers(did as l.DidString);
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[workspace/members/activity] failed to load group members", err, { did });
    }
    return (
      <Banner tone="danger">
        Couldn&apos;t load the activity log right now. Reload the page to try again.
      </Banner>
    );
  }

  if (rawMembers === null) {
    return (
      <Empty
        icon={History}
        title="No activity log"
        description="Activity logs are only available on organization workspaces."
      />
    );
  }
  if (rawMembers === "expired") {
    return (
      <Empty
        icon={History}
        title="Sign in again"
        description="Sign in again to view this organization's activity log."
      />
    );
  }

  const viewerRole = rawMembers.find((member) => member.did === gate.callerDid)?.role ?? null;
  const isAdmin = viewerRole === "admin" || viewerRole === "owner";
  if (!isAdmin) {
    return (
      <Empty
        icon={Lock}
        title="Admins only"
        description="Only admins and owners can view this organization's activity log."
      />
    );
  }

  let session: Awaited<ReturnType<typeof readOAuthSession>>;
  try {
    session = await readOAuthSession();
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[workspace/members/activity] session read failed", err, { did });
    }
    return (
      <Banner tone="danger">
        Couldn&apos;t load the activity log right now. Reload the page to try again.
      </Banner>
    );
  }
  if (session === null || session === "expired") {
    return (
      <SignInAgain path={`${getWorkspaceHref(did)}/members/activity`}>
        Your sign-in has expired. Sign in again to view this organization&apos;s activity log.
      </SignInAgain>
    );
  }

  let entries: AuditEntryView[] = [];
  let cursor: string | undefined;
  let loadError = false;

  try {
    const result = await fetchGroupAuditLog(session, did as l.DidString, { limit: 50 });
    cursor = result.cursor;
    entries = await withActorNames(result.entries);
  } catch (err) {
    unstable_rethrow(err);
    logError("[workspace/members/activity] audit log failed", err, { did });
    loadError = true;
  }

  if (loadError) {
    return (
      <Banner tone="danger">
        Couldn&apos;t load the activity log right now. Reload the page to try again.
      </Banner>
    );
  }

  return (
    <div className="stack">
      <Text tone="muted">Recorded actions taken on this organization&apos;s behalf.</Text>
      <SettingsSection>
        <GroupAuditLogSection
          groupDid={did}
          initialEntries={entries}
          initialCursor={cursor}
          hideHeading
        />
      </SettingsSection>
    </div>
  );
}

function ActivityLogSkeleton() {
  return (
    <div className="divided settings-list" aria-hidden>
      {getSkeletonKeys(5).map((slot) => (
        <div key={slot} className="settings-audit-item">
          <Skeleton variant="line" className="skeleton-heading" />
          <Skeleton variant="line" className="skeleton-meta" />
        </div>
      ))}
    </div>
  );
}

export default function GroupActivityLogPage({
  params,
}: PageProps<"/[actor]/workspace/members/activity">) {
  return (
    <>
      <Suspense fallback={<WorkspaceTitle>Activity log</WorkspaceTitle>}>
        <ActivityLogHeader params={params} />
      </Suspense>
      <Suspense fallback={<ActivityLogSkeleton />}>
        <ActivityLogContent params={params} />
      </Suspense>
    </>
  );
}
