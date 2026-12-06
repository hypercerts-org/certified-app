import { Banner, Button } from "@hypercerts-org/ui-react";
import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { PendingSync } from "@/components/pending-sync";
import { WorkLanes, WorkLanesSkeleton } from "@/components/work-lists";
import { isOwnWorkspace, workspaceDid } from "@/components/workspace-access";
import { WorkspaceTitle } from "@/components/workspace-nav";
import { SessionUnavailableError } from "@/lib/auth/dal";
import { SECTION_ACTION } from "@/lib/button-roles";
import { mergePendingProjects } from "@/lib/hypercerts/pending-writes";
import { getWorkspaceProjects } from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";
import { getMemberships } from "@/lib/memberships";
import { workspaceHref } from "@/lib/routes";

export const metadata: Metadata = { title: "Projects", robots: { index: false } };

async function NewProjectAction({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null;
  return (
    <Button href={`${workspaceHref(did)}/projects/new-project`} {...SECTION_ACTION}>
      <Plus size={16} aria-hidden />
      New project
    </Button>
  );
}

async function Content({ params }: { params: Promise<{ actor: string }> }) {
  const did = await workspaceDid(params);
  if (!did) return null; // no access: the workspace layout says why
  const own = await isOwnWorkspace(did);
  let groupDids: string[] = [];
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
  const {
    entries: indexedEntries,
    hasGroups,
    truncated,
  } = await getWorkspaceProjects(did, groupDids);
  const { entries, pendingRepos } = await mergePendingProjects(did, groupDids, indexedEntries);
  return (
    <>
      {pendingRepos.map((repo) => (
        <PendingSync key={repo} active repo={repo} bucket="projects" />
      ))}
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

/** The workspace's projects in Gallery, sortable List, or Map view. */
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
