import { workspaceHref } from "@/components/cards";
import { NewWorkButton } from "@/components/new-work-button";
import { WorkspaceTabbedLayout, type WorkspaceTabSpec } from "@/components/workspace-section-head";
import { getWork } from "@/lib/hypercerts/queries";

// Workspace → Projects and activities: the account's projects, and its
// activities, each a tab under the section's head (as Badges and
// Endorsements are). Each tab is its own page; counts and rows are cached
// public data. The forms (new-project, new-activity, edit-…) sit beside this
// group, without the tab bar.

const TABS: readonly WorkspaceTabSpec[] = [
  { label: "Projects", path: "" },
  { label: "Activities", path: "/activities" },
];

async function loadCounts(did: string) {
  const work = await getWork(did);
  const plus = work.truncated ? "+" : "";
  const count = (n: number) => (n > 0 ? `${n}${plus}` : undefined);
  return [count(work.projects.length), count(work.activities.length)];
}

export default function ProjectsLayout({
  children,
  params,
}: LayoutProps<"/[actor]/workspace/projects">) {
  return (
    <WorkspaceTabbedLayout
      title="Projects and activities"
      section="/projects"
      tabs={TABS}
      params={params}
      loadCounts={loadCounts}
      renderAction={(did) => <NewWorkButton section={`${workspaceHref(did)}/projects`} />}
    >
      {children}
    </WorkspaceTabbedLayout>
  );
}
