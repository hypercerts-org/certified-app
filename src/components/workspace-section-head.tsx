import { type ReactNode, Suspense } from "react";
import {
  ProfileTabs,
  ProfileTabsSkeleton,
  RouteTabs,
  SegmentedLinksSkeleton,
} from "@/components/route-tabs";
import { workspaceDid } from "@/components/workspace-access";
import { WorkspaceTitle } from "@/components/workspace-nav";
import {
  WorkspaceProfileTabs,
  WorkspaceTabCountsProvider,
} from "@/components/workspace-tab-counts";
import { workspaceHref } from "@/lib/routes";

const RECOGNITION_TABS = [
  { label: "Endorsements", path: "/endorsements", nested: true },
  { label: "Badges", path: "/badges", nested: true },
  { label: "Lists", path: "/lists", nested: true },
] as const;

/** Primary Recognition tab bar (Endorsements, Badges, Lists). */
export function RecognitionTabs() {
  return (
    <Suspense fallback={<ProfileTabsSkeleton labels={RECOGNITION_TABS.map((t) => t.label)} />}>
      <RouteTabs label="Recognition" baseSegments={2} tabs={RECOGNITION_TABS} />
    </Suspense>
  );
}

/**
 * A workspace section's head: its title (below 64rem, the switcher to the
 * other sections) aligned with the section's main action (Endorse someone,
 * New badge, New list; see SECTION_ACTION), followed by its tab bar on the
 * section's hairline.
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
      <div className="work-page-head">
        <WorkspaceTitle>{title}</WorkspaceTitle>
        {action && <div className="workspace-head-action">{action}</div>}
      </div>
      {tabs && <div className="workspace-tabbar">{tabs}</div>}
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

async function SubTabsWithCounts({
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
  return <WorkspaceProfileTabs label={label} tabs={buildTabs(base, specs, counts)} />;
}

async function WorkspaceSubTabs({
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
    <Suspense
      fallback={<ProfileTabs label={label} variant="segmented" tabs={buildTabs(base, specs)} />}
    >
      <SubTabsWithCounts
        did={did}
        base={base}
        label={label}
        specs={specs}
        loadCounts={loadCounts}
      />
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
 * Shared layout shell for the unified Recognition section in Workspace:
 * primary tabs for Endorsements, Badges, and Followers (with the active
 * section's action button in the tab bar), followed by a segmented switch for
 * the section's sub-views (Received / Given / Lists, Received / Awarded / Your
 * badges, Followers / Following).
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
    <WorkspaceTabCountsProvider>
      <WorkspaceSectionHead
        title="Recognition"
        tabs={<RecognitionTabs />}
        action={
          renderAction && (
            <Suspense fallback={null}>
              <WorkspaceAction params={params} renderAction={renderAction} />
            </Suspense>
          )
        }
      />
      <Suspense
        fallback={
          <SegmentedLinksSkeleton
            labels={tabs.map((t) => t.label)}
            current={tabs[0]?.label ?? ""}
          />
        }
      >
        <WorkspaceSubTabs
          params={params}
          section={section}
          label={title}
          specs={tabs}
          loadCounts={loadCounts}
        />
      </Suspense>
      {/* Each page shows its own skeleton while it loads, so a tab switches at once. */}
      {children}
    </WorkspaceTabCountsProvider>
  );
}
