// The workspace's navigation items, shared by the sidebar and the phone menu.

import {
  type HypercertsIcon,
  Overview,
  Profile,
  Projects,
  Recognition,
  Settings,
  Users,
} from "@hypercerts-org/ui-react/icons";
import { getGroupSettingsHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";

export type WorkspaceNavItem = {
  readonly label: string;
  readonly icon: HypercertsIcon;
  readonly href: string;
  readonly matchPrefix: string;
  /** Additional prefixes that mark this item active (e.g. Recognition covers Endorsements, Badges, Followers). */
  readonly matchPrefixes?: readonly string[];
  /** True when only the exact path should mark this item active (Overview). */
  readonly exact?: boolean;
};

/** The Settings item for the active workspace (personal `/settings` or group settings). */
export function getWorkspaceSettingsItem(options: {
  did?: Did;
  isGroup?: boolean;
}): WorkspaceNavItem {
  const { did, isGroup = false } = options;
  const settings = did && isGroup ? getGroupSettingsHref(did) : "/settings";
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
export function getWorkspaceNavItems(options: {
  did?: Did;
  isGroup?: boolean;
  includeSettings?: boolean;
}): readonly WorkspaceNavItem[] {
  const { did, isGroup = false, includeSettings = true } = options;
  const base = did ? getWorkspaceHref(did) : "/workspace";

  const items: WorkspaceNavItem[] = [
    {
      label: "Overview",
      icon: Overview,
      href: base,
      matchPrefix: base,
      exact: true,
    },
    {
      label: "Projects",
      icon: Projects,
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
      icon: Recognition,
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
      icon: Profile,
      href: `${base}/profile`,
      matchPrefix: `${base}/profile`,
    },
  );
  if (includeSettings) {
    items.push(getWorkspaceSettingsItem({ did, isGroup }));
  }
  return items;
}

/** Whether `pathname` belongs to `item`. */
export function isWorkspaceNavItemActive(item: WorkspaceNavItem, pathname: string): boolean {
  const prefixes = item.matchPrefixes ?? [item.matchPrefix];
  if (item.exact) return prefixes.includes(pathname);
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
