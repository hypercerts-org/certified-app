"use client";

// Workspace → Projects: projects only (no activities or activity counts),
// filterable by role (Created by default, plus Funded),
// switchable between uniform Gallery cards, a sortable Table list (period or
// alphabetical), and Map (MapLibre + OpenFreeMap + Esri Satellite), with the
// synced All / My groups / Only mine filter on personal workspaces.

import { Card, Heading, SegmentedControl, Skeleton, Text } from "@hypercerts-org/ui-react";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { Empty } from "@/components/empty";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Folder,
  LayoutGrid,
  List,
  Map as MapIcon,
} from "@/components/icons";
import { IntentLink } from "@/components/intent-link";
import { OwnerPill } from "@/components/owner-pill";
import { ProjectCoverFallback } from "@/components/project-cover-fallback";
import type { ProjectRole, WorkOwner, WorkspaceTrailScope } from "@/lib/hypercerts/queries";
import type { ProjectCard } from "@/lib/hypercerts/views";
import { projectHref } from "@/lib/routes";
import { useWorkspaceScope } from "@/lib/workspace-scope";

const ProjectsMap = dynamic(
  () => import("@/components/projects-map").then((mod) => mod.ProjectsMap),
  {
    ssr: false,
    loading: () => (
      <div className="projects-map-wrap">
        <Card variant="panel" className="projects-map-card">
          <div className="projects-map-stage">
            <Skeleton variant="box" className="location-map-skeleton" />
          </div>
        </Card>
      </div>
    ),
  },
);

export type ProjectLane = {
  project: ProjectCard;
  owner: WorkOwner | null;
  /** For each role, whether the personal account and/or a group has that role. */
  involvement: Record<ProjectRole, { personal: boolean; group: boolean }>;
  /** Earliest to latest date across the project's activities, or null if undated. */
  period: string | null;
  /** UTC timestamps for chronological sorting in List view. */
  periodStartMs: number | null;
  periodEndMs: number | null;
};

type ProjectsViewMode = "gallery" | "list" | "map";
type SortColumn = "title" | "owner" | "location" | "period";
type SortDirection = "asc" | "desc";

const OWNER_OPTIONS: readonly { value: WorkspaceTrailScope; label: string }[] = [
  { value: "all", label: "All" },
  { value: "groups", label: "My organizations" },
  { value: "personal", label: "Personal" },
];

const ROLE_OPTIONS: readonly { value: ProjectRole; label: string }[] = [
  { value: "created", label: "Created" },
  { value: "funded", label: "Funded" },
];

const VIEW_OPTIONS: readonly {
  value: ProjectsViewMode;
  label: string;
  icon: typeof LayoutGrid;
}[] = [
  { value: "gallery", label: "Gallery", icon: LayoutGrid },
  { value: "list", label: "List", icon: List },
  { value: "map", label: "Map", icon: MapIcon },
];

function hasRoleInScope(
  involvement: ProjectLane["involvement"],
  role: ProjectRole,
  scope: WorkspaceTrailScope,
): boolean {
  const entry = involvement[role];
  if (scope === "personal") return entry.personal;
  if (scope === "groups") return entry.group;
  return entry.personal || entry.group;
}

function ownerDisplayName(owner: WorkOwner, selfDid?: string): string {
  return selfDid && owner.did === selfDid ? "You" : owner.name;
}

function ownerSortLabel(owner: WorkOwner | null, selfDid?: string): string {
  return owner ? ownerDisplayName(owner, selfDid) : "";
}

function compareNullableText(a: string | null, b: string | null, dir: SortDirection): number {
  const av = a?.trim() ?? "";
  const bv = b?.trim() ?? "";
  if (!av && !bv) return 0;
  if (!av) return 1;
  if (!bv) return -1;
  const cmp = av.localeCompare(bv, undefined, { sensitivity: "base" });
  return dir === "asc" ? cmp : -cmp;
}

function compareNullableNumber(a: number | null, b: number | null, dir: SortDirection): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (a === b) return 0;
  return dir === "desc" ? b - a : a - b;
}

function comparePeriod(a: ProjectLane, b: ProjectLane, dir: SortDirection): number {
  return (
    compareNullableNumber(a.periodStartMs, b.periodStartMs, dir) ||
    compareNullableNumber(a.periodEndMs, b.periodEndMs, dir) ||
    a.project.title.localeCompare(b.project.title, undefined, { sensitivity: "base" })
  );
}

function SortIcon({
  column,
  active,
  direction,
}: {
  column: SortColumn;
  active: SortColumn;
  direction: SortDirection;
}) {
  if (column !== active) {
    return <ArrowUpDown size={13} className="work-table-sort-icon" aria-hidden />;
  }
  const Icon = direction === "asc" ? ArrowUp : ArrowDown;
  return <Icon size={13} className="work-table-sort-icon" data-active="true" aria-hidden />;
}

/**
 * Account filter (a workspace with organizations), Created/Funded, and
 * Gallery/List/Map. The skeleton renders it too, inert, so nothing moves
 * when the projects arrive.
 */
export function WorkLanesToolbar({
  scope,
  involvement,
  onInvolvementChange,
  roleCounts,
  view,
  onViewChange,
}: {
  scope: { value: WorkspaceTrailScope; onChange: (scope: WorkspaceTrailScope) => void } | null;
  involvement: ProjectRole;
  onInvolvementChange: (involvement: ProjectRole) => void;
  roleCounts: Record<ProjectRole, number> | null;
  view: ProjectsViewMode;
  onViewChange: (view: ProjectsViewMode) => void;
}) {
  return (
    <div className="work-lanes-toolbar">
      <div className="work-lanes-filters">
        {scope && (
          <SegmentedControl
            label="Filter by account"
            value={scope.value}
            onChange={(next) => scope.onChange(next as WorkspaceTrailScope)}
            options={[...OWNER_OPTIONS]}
          />
        )}

        <SegmentedControl
          label="Filter by involvement"
          value={involvement}
          onChange={(next) => onInvolvementChange(next as ProjectRole)}
          options={ROLE_OPTIONS.map((option) => ({
            value: option.value,
            label: (
              <>
                {option.label}
                {roleCounts && roleCounts[option.value] > 0 && (
                  <span className="work-role-chip-count">{roleCounts[option.value]}</span>
                )}
              </>
            ),
          }))}
        />
      </div>

      <SegmentedControl
        label="Projects view"
        className="work-view-switch"
        value={view}
        onChange={(next) => onViewChange(next as ProjectsViewMode)}
        options={VIEW_OPTIONS.map(({ value, label, icon: Icon }) => ({
          value,
          label: (
            <>
              <Icon size={15} aria-hidden />
              {label}
            </>
          ),
        }))}
      />
    </div>
  );
}

const noop = () => {};

/** The toolbar while projects load: the default choices, inert. */
export function WorkLanesToolbarSkeleton() {
  return (
    <div inert>
      <WorkLanesToolbar
        scope={null}
        involvement="created"
        onInvolvementChange={noop}
        roleCounts={null}
        view="gallery"
        onViewChange={noop}
      />
    </div>
  );
}

type WorkProjectsViewProps = {
  did: string;
  lanes: ProjectLane[];
  hasGroups: boolean;
  truncatedNote: string | null;
  mode?: "workspace" | "profile";
  isGroup?: boolean;
};

/**
 * A workspace with organizations: the account filter is the `?scope=` in
 * the address, shared with the Overview. Only this reads the address, so a
 * public profile's Projects needs nothing from the request and prerenders.
 */
export function ScopedWorkProjectsView(props: WorkProjectsViewProps) {
  const [scope, setScope] = useWorkspaceScope();
  return <WorkProjectsView {...props} scope={scope} onScopeChange={setScope} />;
}

export function WorkProjectsView({
  did,
  lanes,
  hasGroups,
  truncatedNote,
  mode = "workspace",
  isGroup = false,
  scope = "all",
  onScopeChange,
}: WorkProjectsViewProps & {
  scope?: WorkspaceTrailScope;
  /** Shows the account filter: you, your organizations, or both. */
  onScopeChange?: (scope: WorkspaceTrailScope) => void;
}) {
  const selfDid = mode === "workspace" ? did : undefined;
  const [role, setRole] = useState<ProjectRole>("created");
  const [view, setView] = useState<ProjectsViewMode>("gallery");
  const [sortColumn, setSortColumn] = useState<SortColumn>("period");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");

  const activeScope: WorkspaceTrailScope = hasGroups ? scope : "all";

  const roleCounts = useMemo(() => {
    const counts: Record<ProjectRole, number> = { created: 0, funded: 0 };
    for (const lane of lanes) {
      if (hasRoleInScope(lane.involvement, "created", activeScope)) counts.created += 1;
      if (hasRoleInScope(lane.involvement, "funded", activeScope)) counts.funded += 1;
    }
    return counts;
  }, [lanes, activeScope]);

  const visibleLanes = useMemo(
    () => lanes.filter((lane) => hasRoleInScope(lane.involvement, role, activeScope)),
    [lanes, role, activeScope],
  );

  const showOwnerColumn = hasGroups || role === "funded";

  const sortedLanes = useMemo(() => {
    const copy = [...visibleLanes];
    copy.sort((a, b) => {
      switch (sortColumn) {
        case "title":
          return compareNullableText(a.project.title, b.project.title, sortDirection);
        case "owner":
          return (
            compareNullableText(
              ownerSortLabel(a.owner, selfDid),
              ownerSortLabel(b.owner, selfDid),
              sortDirection,
            ) || compareNullableText(a.project.title, b.project.title, "asc")
          );
        case "location":
          return (
            compareNullableText(a.project.location, b.project.location, sortDirection) ||
            compareNullableText(a.project.title, b.project.title, "asc")
          );
        default:
          return comparePeriod(a, b, sortDirection);
      }
    });
    return copy;
  }, [visibleLanes, sortColumn, sortDirection, selfDid]);

  const toggleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortColumn(column);
    setSortDirection(column === "period" ? "desc" : "asc");
  };

  const ariaSortFor = (column: SortColumn): "ascending" | "descending" | "none" =>
    sortColumn === column ? (sortDirection === "asc" ? "ascending" : "descending") : "none";

  const onlyFunded = role === "funded";

  return (
    <div className="work-lanes">
      <WorkLanesToolbar
        scope={hasGroups && onScopeChange ? { value: scope, onChange: onScopeChange } : null}
        involvement={role}
        onInvolvementChange={setRole}
        roleCounts={roleCounts}
        view={view}
        onViewChange={setView}
      />

      {visibleLanes.length === 0 ? (
        <Empty
          icon={Folder}
          title={
            onlyFunded
              ? "No funded projects yet"
              : activeScope === "personal"
                ? "No personal projects yet"
                : activeScope === "groups"
                  ? "No organization projects yet"
                  : "No projects yet"
          }
          description={
            mode === "profile"
              ? onlyFunded
                ? "Projects this account has funded will appear here."
                : "Projects published by this account will appear here."
              : isGroup
                ? onlyFunded
                  ? "Projects this organization has funded will appear here."
                  : "Projects created by this organization will appear here."
                : onlyFunded
                  ? activeScope === "groups"
                    ? "Projects your organizations have funded will appear here."
                    : activeScope === "personal" || !hasGroups
                      ? "Projects you have funded will appear here."
                      : "Projects you or your organizations have funded will appear here."
                  : activeScope === "personal"
                    ? "Projects you create under your own account will appear here."
                    : activeScope === "groups"
                      ? "Projects created by your organizations will appear here."
                      : hasGroups
                        ? "Projects you or your organizations create will appear here."
                        : "Publish a project to showcase your work, share updates, and bring funding receipts and badges together in one place."
          }
        />
      ) : view === "map" ? (
        <ProjectsMap items={visibleLanes} selfDid={selfDid} />
      ) : view === "gallery" ? (
        <ul className="work-gallery-grid">
          {visibleLanes.map(({ project, owner, period }) => {
            const when = period ?? project.createdAt;
            return (
              <li key={project.uri} className="work-gallery-card">
                <IntentLink href={projectHref(project)} className="work-gallery-link">
                  <span className="work-gallery-cover">
                    {project.imageUrl ? (
                      // biome-ignore lint/performance/noImgElement: indexed images come from many hosts
                      <img src={project.imageUrl} alt="" loading="lazy" />
                    ) : (
                      <ProjectCoverFallback title={project.title} seed={project.uri} />
                    )}
                    {owner && (
                      <OwnerPill
                        label={ownerDisplayName(owner, selfDid)}
                        isGroup={owner.isGroup}
                        className="work-gallery-owner-overlay"
                      />
                    )}
                  </span>
                  <div className="work-gallery-body">
                    <div className="work-gallery-copy">
                      <Heading level={2} size="heading" className="work-gallery-title" dir="auto">
                        {project.title}
                      </Heading>
                      {project.location && (
                        <Text size="body-sm" tone="muted" className="work-gallery-meta" dir="auto">
                          {project.location}
                        </Text>
                      )}
                    </div>
                    {when && (
                      <div className="work-gallery-foot">
                        <Text as="span" size="body-sm" tone="muted" className="work-gallery-date">
                          {when}
                        </Text>
                      </div>
                    )}
                  </div>
                </IntentLink>
              </li>
            );
          })}
        </ul>
      ) : (
        <Card variant="panel" className="work-table-card">
          <div className="work-table-scroll">
            <table className="work-table">
              <thead>
                <tr>
                  <th scope="col" aria-sort={ariaSortFor("title")}>
                    <button
                      type="button"
                      className="work-table-sort"
                      onClick={() => toggleSort("title")}
                    >
                      Project
                      <SortIcon column="title" active={sortColumn} direction={sortDirection} />
                    </button>
                  </th>
                  {showOwnerColumn && (
                    <th scope="col" aria-sort={ariaSortFor("owner")}>
                      <button
                        type="button"
                        className="work-table-sort"
                        onClick={() => toggleSort("owner")}
                      >
                        Owner
                        <SortIcon column="owner" active={sortColumn} direction={sortDirection} />
                      </button>
                    </th>
                  )}
                  <th
                    scope="col"
                    aria-sort={ariaSortFor("location")}
                    className="work-table-col-location"
                  >
                    <button
                      type="button"
                      className="work-table-sort"
                      onClick={() => toggleSort("location")}
                    >
                      Location
                      <SortIcon column="location" active={sortColumn} direction={sortDirection} />
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={ariaSortFor("period")}
                    className="work-table-col-period"
                  >
                    <button
                      type="button"
                      className="work-table-sort work-table-sort-end"
                      onClick={() => toggleSort("period")}
                    >
                      Period
                      <SortIcon column="period" active={sortColumn} direction={sortDirection} />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedLanes.map(({ project, owner, period }) => {
                  const when = period ?? project.createdAt;
                  const thumbUrl = project.avatarUrl ?? project.imageUrl;
                  return (
                    <tr key={project.uri} className="work-table-row">
                      <td className="work-table-cell-project">
                        <IntentLink href={projectHref(project)} className="work-table-project-link">
                          <span className="work-table-thumb" aria-hidden>
                            {thumbUrl ? (
                              // biome-ignore lint/performance/noImgElement: indexed images come from many hosts
                              <img src={thumbUrl} alt="" loading="lazy" />
                            ) : (
                              <Folder size={16} strokeWidth={1.5} />
                            )}
                          </span>
                          <span className="work-table-title" dir="auto">
                            {project.title}
                          </span>
                        </IntentLink>
                      </td>
                      {showOwnerColumn && (
                        <td className="work-table-cell-owner">
                          {owner ? (
                            <OwnerPill
                              label={ownerDisplayName(owner, selfDid)}
                              isGroup={owner.isGroup}
                            />
                          ) : (
                            <span className="work-table-empty">–</span>
                          )}
                        </td>
                      )}
                      <td className="work-table-cell-location" dir="auto">
                        {project.location ?? <span className="work-table-empty">–</span>}
                      </td>
                      <td className="work-table-cell-period">
                        {when ?? <span className="work-table-empty">–</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {truncatedNote && <p className="work-note">{truncatedNote}</p>}
    </div>
  );
}
