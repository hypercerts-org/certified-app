"use client";

import {
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  SegmentedControl,
} from "@hypercerts-org/ui-react";
import { Check, ChevronDown, LayoutGrid, List, Map as MapIcon } from "@/components/icons";
import type { ProjectRole, WorkspaceTrailScope } from "@/lib/hypercerts/queries";

export type ProjectsViewMode = "gallery" | "list" | "map";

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

/**
 * Account filter (a workspace with organizations), Created/Funded, and
 * Gallery/List/Map (inline segmented control on tablet/desktop; compact
 * icon+chevron dropdown beside Created/Funded on phones so the toolbar stays
 * to 2 rows instead of 3). The skeleton renders it too, inert, so nothing
 * moves when the projects arrive.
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
  const activeView = VIEW_OPTIONS.find((option) => option.value === view) ?? VIEW_OPTIONS[0];
  const ActiveViewIcon = activeView.icon;

  return (
    <div className="work-lanes-toolbar">
      {scope && (
        <div className="work-lanes-scope">
          <SegmentedControl
            label="Filter by account"
            value={scope.value}
            onChange={(next) => scope.onChange(next as WorkspaceTrailScope)}
            options={[...OWNER_OPTIONS]}
          />
        </div>
      )}

      <div className="work-lanes-bar">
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

        <Menu className="work-view-menu phone-only">
          <MenuTrigger asChild>
            <button
              type="button"
              className="work-view-menu-trigger"
              aria-label={`Projects view: ${activeView.label}`}
            >
              <ActiveViewIcon size={15} aria-hidden />
              <ChevronDown
                size={11}
                strokeWidth={2.25}
                className="work-view-menu-chevron"
                aria-hidden
              />
            </button>
          </MenuTrigger>
          <MenuContent label="Projects view" align="end">
            {VIEW_OPTIONS.map(({ value, label, icon: Icon }) => (
              <MenuItem
                key={value}
                onClick={() => onViewChange(value)}
                aria-current={value === view ? "true" : undefined}
              >
                <Icon size={15} aria-hidden />
                <span className="menu-row-text">{label}</span>
                {value === view && <Check size={14} aria-hidden />}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      </div>

      <SegmentedControl
        label="Projects view"
        className="work-view-switch desktop-only"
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
