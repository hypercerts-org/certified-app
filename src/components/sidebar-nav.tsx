"use client";

import { Eyebrow } from "@hypercerts-org/ui-react";
import {
  Compass,
  HandCoins,
  LayoutGrid,
  type LucideIcon,
  Map as MapIcon,
  Network,
  Newspaper,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, Suspense, useId } from "react";
import { LinkPending } from "@/components/link-pending";
import {
  isWorkspaceNavItemActive,
  workspaceNavItems,
  workspaceSettingsItem,
} from "@/components/workspace-sections";
import { safeDecodePathname } from "@/lib/validate";

// The sidebar's pieces: the search, then the app's pages in groups
// (Workspace, Network, Ecosystem), with Help at the foot. What is the same
// for everyone renders at once; app-sidebar.tsx streams in the few pieces
// that depend on who is signed in.

type Item = {
  label: string;
  icon: LucideIcon;
  href: string;
  isActive?: (pathname: string) => boolean;
};

const under = (base: string) => (pathname: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

function workspaceItems(did: string, isGroup: boolean): Item[] {
  return workspaceNavItems({ did, isGroup, includeSettings: false }).map((item) => ({
    label: item.label,
    icon: item.icon,
    href: item.href,
    isActive: (pathname) => isWorkspaceNavItemActive(item, pathname),
  }));
}

function settingsItems(did: string, isGroup: boolean): Item[] {
  const item = workspaceSettingsItem({ did, isGroup });
  return [
    {
      label: item.label,
      icon: item.icon,
      href: item.href,
      isActive: (pathname) => isWorkspaceNavItemActive(item, pathname),
    },
  ];
}

// The Feed follows your account, so it is signed-in only.
const FEED: readonly Item[] = [
  { label: "Feed", icon: Newspaper, href: "/feed", isActive: under("/feed") },
];

const NETWORK: readonly Item[] = [
  { label: "Explore", icon: Compass, href: "/explore", isActive: under("/explore") },
  { label: "Graph", icon: Network, href: "/graph", isActive: under("/graph") },
  { label: "Map", icon: MapIcon, href: "/map", isActive: under("/map") },
  { label: "Funding", icon: HandCoins, href: "/funding", isActive: under("/funding") },
];

const ECOSYSTEM: readonly Item[] = [
  { label: "Apps", icon: LayoutGrid, href: "/apps", isActive: under("/apps") },
];

function Row({ item, pathname }: { item: Item; pathname: string | null }) {
  const { label, icon: Icon, href } = item;
  const active = (pathname !== null && item.isActive?.(pathname)) || false;
  return (
    <Link
      prefetch
      href={href}
      className="sidebar-item"
      data-tooltip={label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
    >
      <Icon size={18} strokeWidth={active ? 2 : 1.5} aria-hidden />
      <span className="sidebar-item-label">{label}</span>
      <LinkPending />
    </Link>
  );
}

function RowsView({ items, pathname }: { items: readonly Item[]; pathname: string | null }) {
  return items.map((item) => (
    <li key={item.label}>
      <Row item={item} pathname={pathname} />
    </li>
  ));
}

function RowsHere({ items }: { items: readonly Item[] }) {
  return <RowsView items={items} pathname={safeDecodePathname(usePathname())} />;
}

/**
 * One group's rows. The page marks its own row once the path is read; until
 * then (prerendering) the same rows show, none marked, so nothing moves.
 */
export function SidebarRows(
  props:
    | { group: "network" | "feed" | "ecosystem" }
    | { group: "workspace" | "settings"; did: string; isGroup: boolean },
) {
  const items =
    props.group === "workspace"
      ? workspaceItems(props.did, props.isGroup)
      : props.group === "settings"
        ? settingsItems(props.did, props.isGroup)
        : { network: NETWORK, feed: FEED, ecosystem: ECOSYSTEM }[props.group];
  return (
    <Suspense fallback={<RowsView items={items} pathname={null} />}>
      <RowsHere items={items} />
    </Suspense>
  );
}

export function SidebarGroup({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="sidebar-group">
      <Eyebrow as="p" id={id} className="sidebar-group-label">
        {label}
      </Eyebrow>
      <ul className="sidebar-list" aria-labelledby={id}>
        {children}
      </ul>
    </div>
  );
}
