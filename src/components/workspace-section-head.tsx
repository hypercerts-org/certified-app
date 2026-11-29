import { type ReactNode, Suspense } from "react";
import { workspaceHref } from "@/components/cards";
import { ProfileTabs, ProfileTabsSkeleton } from "@/components/profile-actions";
import { workspaceDid } from "@/components/workspace-access";
import { WorkspaceTitle } from "@/components/workspace-nav";

/**
 * A workspace section's head: its title (below 64rem, the switcher to the
 * other sections), then its tab bar (`tabs`, usually
 * ProfileTabs streaming in its counts) on the section's hairline, with its
 * main action at the bar's right end when the section has one (Create badge,
 * Endorse someone; see SECTION_ACTION). Every workspace section uses this,
 * so the bar, its line and the action sit the same in all of them; one
 * without tabs (Lists) keeps the line and the action.
 */
export function WorkspaceSectionHead({
  title,
  tabs,
  action,
}: {
  title: string;
  tabs?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <>
      <WorkspaceTitle>{title}</WorkspaceTitle>
      <div className="workspace-tabbar">
        {tabs}
        {action && <div className="workspace-tabbar-action">{action}</div>}
      </div>
    </>
  );
}

export type WorkspaceTabSpec = { readonly label: string; readonly path: string };

function buildTabs(
  base: string,
  specs: readonly WorkspaceTabSpec[],
  counts?: (string | undefined)[],
) {
  return specs.map((spec, i) => ({
    label: spec.label,
    href: `${base}${spec.path}`,
    count: counts?.[i],
  }));
}

async function TabsWithCounts({
  did,
  base,
  label,
  specs,
  loadCounts,
}: {
  did: string;
  base: string;
  label: string;
  specs: readonly WorkspaceTabSpec[];
  loadCounts: (did: string) => Promise<(string | undefined)[]>;
}) {
  const counts = await loadCounts(did);
  return <ProfileTabs label={label} tabs={buildTabs(base, specs, counts)} />;
}

async function WorkspaceTabs({
  params,
  section,
  label,
  specs,
  loadCounts,
}: {
  params: Promise<{ actor: string }>;
  section: string;
  label: string;
  specs: readonly WorkspaceTabSpec[];
  loadCounts: (did: string) => Promise<(string | undefined)[]>;
}) {
  const did = await workspaceDid(params);
  if (!did) return null;
  const base = `${workspaceHref(did)}${section}`;
  return (
    <Suspense fallback={<ProfileTabs label={label} tabs={buildTabs(base, specs)} />}>
      <TabsWithCounts did={did} base={base} label={label} specs={specs} loadCounts={loadCounts} />
    </Suspense>
  );
}

async function WorkspaceAction({
  params,
  renderAction,
}: {
  params: Promise<{ actor: string }>;
  renderAction: (did: string) => ReactNode;
}) {
  const did = await workspaceDid(params);
  if (!did) return null;
  return renderAction(did);
}

/**
 * Shared layout shell for tabbed workspace sections (Badges, Endorsements,
 * Followers, Projects): streams the tab bar, its counts, and an optional
 * section action behind independent Suspense boundaries above `children`.
 */
export function WorkspaceTabbedLayout({
  title,
  section,
  tabs,
  params,
  loadCounts,
  renderAction,
  children,
}: {
  title: string;
  /** Section path under `/{actor}/workspace`, e.g. `"/badges"`. */
  section: string;
  tabs: readonly WorkspaceTabSpec[];
  params: Promise<{ actor: string }>;
  loadCounts: (did: string) => Promise<(string | undefined)[]>;
  renderAction?: (did: string) => ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <WorkspaceSectionHead
        title={title}
        tabs={
          <Suspense fallback={<ProfileTabsSkeleton labels={tabs.map((t) => t.label)} />}>
            <WorkspaceTabs
              params={params}
              section={section}
              label={title}
              specs={tabs}
              loadCounts={loadCounts}
            />
          </Suspense>
        }
        action={
          renderAction && (
            <Suspense fallback={null}>
              <WorkspaceAction params={params} renderAction={renderAction} />
            </Suspense>
          )
        }
      />
      {/* Each page shows its own skeleton while it loads, so a tab switches at once. */}
      {children}
    </>
  );
}
