// /[actor]/workspace/projects: the workspace's projects in Gallery, sortable
// List, or Map view.

import { Banner, Button } from "@hypercerts-org/ui-react";
import { Plus } from "@hypercerts-org/ui-react/icons";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PhoneHeaderAction } from "@/components/layout/phone-header-action";
import { SECTION_ACTION } from "@/components/ui/button-roles";
import { WorkLanes, WorkLanesSkeleton } from "@/components/workspace/work-lists";
import { getWorkspaceDid, isOwnWorkspace } from "@/components/workspace/workspace-access";
import { WorkspaceTitle } from "@/components/workspace/workspace-nav";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { SessionUnavailableError } from "@/server/auth/dal";
import { getMemberships } from "@/server/groups/memberships";
import { getAccountProjects } from "@/server/hypercerts/queries";
import { logError } from "@/server/telemetry/log";

export const metadata: Metadata = { title: "Projects", robots: { index: false } };

async function NewProjectAction({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null;
  const href = `${getWorkspaceHref(did)}/projects/new-project`;
  return (
    <>
      <Button href={href} {...SECTION_ACTION} className="desktop-only">
        <Plus size={16} aria-hidden />
        New project
      </Button>
      <PhoneHeaderAction>
        <Button href={href} {...SECTION_ACTION} aria-label="New project">
          <Plus size={16} aria-hidden />
          New
        </Button>
      </PhoneHeaderAction>
    </>
  );
}

async function Content({ params }: { params: Promise<{ actor: string }> }) {
  const did = await getWorkspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const own = await isOwnWorkspace(did);
  let groupDids: Did[] = [];
  let groupsWarning: string | null = null;
  if (own) {
    try {
      const memberships = await getMemberships();
      if (Array.isArray(memberships)) {
        groupDids = memberships.map((m) => m.groupDid);
      } else if (memberships === "expired") {
        groupsWarning =
          "Your sign-in expired — sign in again to include projects from your groups.";
      }
    } catch (err) {
      unstable_rethrow(err);
      if (!(err instanceof SessionUnavailableError)) {
        logError("[workspace/projects] membership lookup failed", err, { did });
      }
      groupsWarning =
        "Group projects couldn't be loaded right now. Showing your personal projects only.";
    }
  }
  const { entries, hasGroups, truncated } = await getAccountProjects(did, groupDids);
  return (
    <>
      {groupsWarning && <Banner tone="warning">{groupsWarning}</Banner>}
      <WorkLanes
        did={did}
        entries={entries}
        hasGroups={hasGroups}
        truncated={truncated}
        isGroup={!own}
      />
    </>
  );
}

export default function Page({ params }: PageProps<"/[actor]/workspace/projects">) {
  return (
    <>
      <div className="work-page-head">
        <WorkspaceTitle>Projects</WorkspaceTitle>
        <Suspense fallback={null}>
          <NewProjectAction params={params} />
        </Suspense>
      </div>
      <Suspense fallback={<WorkLanesSkeleton />}>
        <Content params={params} />
      </Suspense>
    </>
  );
}
