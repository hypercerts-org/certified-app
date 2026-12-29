// The head of a workspace section: its title, main action and tabs.

import { type ReactNode, Suspense } from "react";
import { PhoneHeaderAction } from "@/components/layout/phone-header-action";
import {
  ProfileTabs,
  ProfileTabsSkeleton,
  RouteTabs,
  SegmentedLinksSkeleton,
} from "@/components/ui/route-tabs";
import { getWorkspaceDid } from "@/components/workspace/workspace-access";
import { WorkspaceTitle } from "@/components/workspace/workspace-nav";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";

const RECOGNITION_TABS = [
  { label: "Endorsements", path: "/endorsements", nested: true },
  { label: "Badges", path: "/badges", nested: true },
  { label: "Followers", path: "/followers", nested: true },
  { label: "Lists", path: "/lists", nested: true },
] as const;

/** Primary Recognition tab bar (Endorsements, Badges, Followers, Lists). */
export function RecognitionTabs() {
  return (
    <Suspense fallback={<ProfileTabsSkeleton labels={RECOGNITION_TABS.map((t) => t.label)} />}>
      <RouteTabs label="Recognition" baseSegments={2} tabs={RECOGNITION_TABS} />
    </Suspense>
  );
}

/**
 * A workspace section's head: its semantic title aligned with the section's
 * main action (Endorse someone, Create badge, New list; see SECTION_ACTION),
 * followed by its tab bar on the section's hairline. Pass `phoneAction={false}`
 * when `action` portals its own phone trigger (so stateful dialogs stay mounted
 * outside `PhoneHeaderAction`).
 */
export function WorkspaceSectionHead({
  title,
  tabs,
  action,
  phoneAction,
}: {
  title: string;
  tabs?: ReactNode;
  action?: ReactNode;
  phoneAction?: ReactNode | false;
}) {
  const selfPortaling = phoneAction === false;
  const mobileAction = selfPortaling ? null : (phoneAction ?? action);
  return (
    <>
      <div className="work-page-head">
        <WorkspaceTitle>{title}</WorkspaceTitle>
        {action && (
          <div
            className={
              selfPortaling ? "workspace-head-action" : "workspace-head-action desktop-only"
            }
          >
            {action}
          </div>
        )}
      </div>
      {mobileAction && <PhoneHeaderAction>{mobileAction}</PhoneHeaderAction>}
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
  did: Did;
  base: string;
  label: string;
  specs: readonly WorkspaceTabSpec[];
  loadCounts: (did: Did) => Promise<(string | undefined)[]>;
}) {
  const counts = await loadCounts(did);
  return <ProfileTabs label={label} variant="segmented" tabs={buildTabs(base, specs, counts)} />;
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
  loadCounts: (did: Did) => Promise<(string | undefined)[]>;
}) {
  const did = await getWorkspaceDid(params);
  if (!did) return null;
  const base = `${getWorkspaceHref(did)}${section}`;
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
  renderAction: (did: Did) => ReactNode;
}) {
  const did = await getWorkspaceDid(params);
  if (!did) return null;
  return renderAction(did);
}

/**
 * Shared layout shell for the unified Recognition section in Workspace:
 * primary tabs for Endorsements, Badges, Followers and Lists (with the active
 * section's action button in the tab bar), followed by a segmented switch for
 * the section's sub-views (Received / Given / Endorsement lists, Received /
 * Awarded, Followers / Following).
 */
export function WorkspaceTabbedLayout({
  title,
  section,
  tabs,
  params,
  loadCounts,
  renderAction,
  renderPhoneAction,
  children,
}: {
  title: string;
  /** Section path under `/{actor}/workspace`, e.g. `"/badges"`. */
  section: string;
  tabs: readonly WorkspaceTabSpec[];
  params: Promise<{ actor: string }>;
  loadCounts: (did: Did) => Promise<(string | undefined)[]>;
  renderAction?: (did: Did) => ReactNode;
  renderPhoneAction?: false | ((did: Did) => ReactNode);
  children: ReactNode;
}) {
  const selfPortaling = renderPhoneAction === false;
  const phoneActionRenderer = selfPortaling ? undefined : (renderPhoneAction ?? renderAction);
  return (
    <>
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
        phoneAction={
          selfPortaling
            ? false
            : phoneActionRenderer && (
                <Suspense fallback={null}>
                  <WorkspaceAction params={params} renderAction={phoneActionRenderer} />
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
    </>
  );
}
