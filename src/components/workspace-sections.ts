import {
  Award,
  FolderGit2,
  LayoutDashboard,
  type LucideIcon,
  Settings,
  UserRound,
  Users,
} from "lucide-react";
import { groupSettingsHref, workspaceHref } from "@/lib/routes";

export type WorkspaceNavItem = {
  readonly label: string;
  readonly icon: LucideIcon;
  readonly href: string;
  readonly matchPrefix: string;
  /** Additional prefixes that mark this item active (e.g. Recognition covers Endorsements, Badges, Followers). */
  readonly matchPrefixes?: readonly string[];
  /** True when only the exact path should mark this item active (Overview). */
  readonly exact?: boolean;
};

/** The Settings item for the active workspace (personal `/settings` or group settings). */
export function workspaceSettingsItem(options: {
  did?: string;
  isGroup?: boolean;
}): WorkspaceNavItem {
  const { did, isGroup = false } = options;
  const settings = did && isGroup ? groupSettingsHref(did) : "/settings";
  return {
    label: "Settings",
    icon: Settings,
    href: settings,
    matchPrefix: settings,
  };
}

/**
 * A workspace's navigation items, in order, shared by the desktop sidebar and
 * the mobile workspace switcher:
 * - Individual: Overview, Projects, Organizations, Recognition, Profile, Settings
 * - Group:      Overview, Projects, Members, Recognition, Profile, Settings
 */
export function workspaceNavItems(options: {
  did?: string;
  isGroup?: boolean;
  includeSettings?: boolean;
}): readonly WorkspaceNavItem[] {
  const { did, isGroup = false, includeSettings = true } = options;
  const base = did ? workspaceHref(did) : "/workspace";

  const items: WorkspaceNavItem[] = [
    {
      label: "Overview",
      icon: LayoutDashboard,
      href: base,
      matchPrefix: base,
      exact: true,
    },
    {
      label: "Projects",
      icon: FolderGit2,
      href: `${base}/projects`,
      matchPrefix: `${base}/projects`,
    },
  ];
  if (isGroup) {
    items.push({
      label: "Members",
      icon: Users,
      href: `${base}/members`,
      matchPrefix: `${base}/members`,
    });
  } else {
    items.push({
      label: "Organizations",
      icon: Users,
      href: `${base}/groups`,
      matchPrefix: `${base}/groups`,
    });
  }
  items.push(
    {
      label: "Recognition",
      icon: Award,
      href: `${base}/endorsements`,
      matchPrefix: `${base}/endorsements`,
      matchPrefixes: [
        `${base}/endorsements`,
        `${base}/badges`,
        `${base}/followers`,
        `${base}/lists`,
      ],
    },
    {
      label: "Profile",
      icon: UserRound,
      href: `${base}/profile`,
      matchPrefix: `${base}/profile`,
    },
  );
  if (includeSettings) {
    items.push(workspaceSettingsItem({ did, isGroup }));
  }
  return items;
}

/** Whether `pathname` belongs to `item`. */
export function isWorkspaceNavItemActive(item: WorkspaceNavItem, pathname: string): boolean {
  const prefixes = item.matchPrefixes ?? [item.matchPrefix];
  if (item.exact) return prefixes.includes(pathname);
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
