"use client";

// The controls above a project list: account filter, created or funded, and the
// view.

import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
} from "@hypercerts-org/ui-react";
import {
  Check,
  ChevronDown,
  LayoutGrid,
  List,
  Map as MapIcon,
} from "@hypercerts-org/ui-react/icons";
import { type ReactNode, useState } from "react";
import type { ProjectRole, WorkspaceScope } from "@/server/hypercerts/queries";

export type ProjectsViewMode = "gallery" | "list" | "map";

type DropdownOption<T extends string> = {
  value: T;
  label: string;
  icon?: typeof LayoutGrid;
  count?: number;
};

const OWNER_OPTIONS: readonly { value: WorkspaceScope; label: string }[] = [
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

function ToolbarDropdown<T extends string>({
  label,
  value,
  options,
  onChange,
  align = "start",
  className,
}: {
  label: string;
  value: T;
  options: readonly DropdownOption<T>[];
  onChange: (next: T) => void;
  align?: "start" | "end";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const active = options.find((option) => option.value === value) ?? options[0];
  const ActiveIcon = active.icon;
  return (
    <Popover
      kind="navigation"
      open={open}
      onOpenChange={setOpen}
      className={className ? `work-filter-menu ${className}` : "work-filter-menu"}
    >
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          className="work-filter-menu-trigger"
          aria-label={`${label}: ${active.label}`}
        >
          {ActiveIcon && <ActiveIcon size={14} className="work-filter-menu-icon" aria-hidden />}
          <span className="work-filter-menu-label">{active.label}</span>
          {active.count !== undefined && active.count > 0 && (
            <span className="work-role-chip-count">{active.count}</span>
          )}
          <ChevronDown size={12} strokeWidth={2} className="work-filter-menu-chevron" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent label={label} align={align} className="work-filter-menu-panel">
        <ul className="menu-list">
          {options.map(({ value: optionValue, label: optionLabel, icon: Icon, count }) => {
            const selected = optionValue === value;
            return (
              <li key={optionValue}>
                <button
                  type="button"
                  aria-pressed={selected}
                  className="menu-row"
                  onClick={(event) => {
                    const trigger = event.currentTarget
                      .closest(".work-filter-menu")
                      ?.querySelector<HTMLButtonElement>(".work-filter-menu-trigger");
                    onChange(optionValue);
                    setOpen(false);
                    trigger?.focus();
                  }}
                >
                  {Icon && <Icon size={15} aria-hidden />}
                  <span className="menu-row-text">{optionLabel}</span>
                  {count !== undefined && count > 0 && (
                    <span className="work-role-chip-count">{count}</span>
                  )}
                  {selected && <Check size={14} aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Account filter (a workspace with organizations), Created/Funded, and
 * Gallery/List/Map: inline segmented controls on tablet/desktop, and one
 * compact row of dropdown buttons on phones (`< 48rem`). The skeleton renders
 * it too, inert, so nothing moves when the projects arrive.
 */
export function WorkLanesToolbar({
  scope,
  involvement,
  onInvolvementChange,
  roleCounts,
  view,
  onViewChange,
}: {
  scope: { value: WorkspaceScope; onChange: (scope: WorkspaceScope) => void } | null;
  involvement: ProjectRole;
  onInvolvementChange: (involvement: ProjectRole) => void;
  roleCounts: Record<ProjectRole, number> | null;
  view: ProjectsViewMode;
  onViewChange: (view: ProjectsViewMode) => void;
}) {
  const roleDropdownOptions: DropdownOption<ProjectRole>[] = ROLE_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
    count: roleCounts ? roleCounts[option.value] : undefined,
  }));

  const desktopRoleOptions: { value: ProjectRole; label: ReactNode }[] = ROLE_OPTIONS.map(
    (option) => ({
      value: option.value,
      label: (
        <>
          {option.label}
          {roleCounts && roleCounts[option.value] > 0 && (
            <span className="work-role-chip-count">{roleCounts[option.value]}</span>
          )}
        </>
      ),
    }),
  );

  return (
    <div className="work-lanes-toolbar">
      <div className="work-lanes-mobile phone-only">
        {scope && (
          <ToolbarDropdown
            label="Filter by account"
            value={scope.value}
            options={OWNER_OPTIONS}
            onChange={scope.onChange}
            className="work-filter-menu--scope"
          />
        )}
        <ToolbarDropdown
          label="Filter by involvement"
          value={involvement}
          options={roleDropdownOptions}
          onChange={onInvolvementChange}
        />
        <ToolbarDropdown
          label="Projects view"
          value={view}
          options={VIEW_OPTIONS}
          onChange={onViewChange}
          align="end"
          className="work-filter-menu--end"
        />
      </div>

      <div className="work-lanes-filters desktop-only">
        {scope && (
          <SegmentedControl
            label="Filter by account"
            value={scope.value}
            onChange={(next) => scope.onChange(next as WorkspaceScope)}
            options={[...OWNER_OPTIONS]}
          />
        )}

        <SegmentedControl
          label="Filter by involvement"
          value={involvement}
          onChange={(next) => onInvolvementChange(next as ProjectRole)}
          options={desktopRoleOptions}
        />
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

const doNothing = () => {};

/** The toolbar while projects load: the default choices, inert. */
export function WorkLanesToolbarSkeleton() {
  return (
    <div inert>
      <WorkLanesToolbar
        scope={null}
        involvement="created"
        onInvolvementChange={doNothing}
        roleCounts={null}
        view="gallery"
        onViewChange={doNothing}
      />
    </div>
  );
}
