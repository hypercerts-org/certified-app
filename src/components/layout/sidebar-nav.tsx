"use client";

// The sidebar's pieces: the search, then the app's pages in groups
// (Workspace, Network, Ecosystem), with Help at the foot. What is the same
// for everyone renders at once; app-sidebar.tsx streams in the few pieces
// that depend on who is signed in.

import { Eyebrow } from "@hypercerts-org/ui-react";
import type { HypercertsIcon } from "@hypercerts-org/ui-react/icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, Suspense, useId } from "react";
import { APPS_PAGE, FEED_PAGE, NETWORK_PAGES } from "@/components/layout/site-sections";
import { LinkPending } from "@/components/ui/link-pending";
import {
  getWorkspaceNavItems,
  getWorkspaceSettingsItem,
  isWorkspaceNavItemActive,
} from "@/components/workspace/workspace-sections";
import type { Did } from "@/lib/records/identifiers";
import { decodePathname } from "@/lib/records/validate";

type Item = {
  label: string;
  icon: HypercertsIcon;
  href: string;
  isActive?: (pathname: string) => boolean;
};

function getWorkspaceItems(did: Did, isGroup: boolean): Item[] {
  return getWorkspaceNavItems({ did, isGroup, includeSettings: false }).map((item) => ({
    label: item.label,
    icon: item.icon,
    href: item.href,
    isActive: (pathname) => isWorkspaceNavItemActive(item, pathname),
  }));
}

function getSettingsItems(did: Did, isGroup: boolean): Item[] {
  const item = getWorkspaceSettingsItem({ did, isGroup });
  return [
    {
      label: item.label,
      icon: item.icon,
      href: item.href,
      isActive: (pathname) => isWorkspaceNavItemActive(item, pathname),
    },
  ];
}

const FEED: readonly Item[] = [FEED_PAGE];
const ECOSYSTEM: readonly Item[] = [APPS_PAGE];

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
  return <RowsView items={items} pathname={decodePathname(usePathname())} />;
}

/**
 * One group's rows. The page marks its own row once the path is read; until
 * then (prerendering) the same rows show, none marked, so nothing moves.
 */
export function SidebarRows(
  props:
    | { group: "network" | "feed" | "ecosystem" }
    | { group: "workspace" | "settings"; did: Did; isGroup: boolean },
) {
  const items =
    props.group === "workspace"
      ? getWorkspaceItems(props.did, props.isGroup)
      : props.group === "settings"
        ? getSettingsItems(props.did, props.isGroup)
        : { network: NETWORK_PAGES, feed: FEED, ecosystem: ECOSYSTEM }[props.group];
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
