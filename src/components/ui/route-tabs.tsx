"use client";

// Tabs that are links, each with its own URL.

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { suppressNextScrollToTop } from "@/components/layout/scroll-to-top";
import { IntentLink } from "@/components/ui/intent-link";
import { safeDecodePathname } from "@/lib/records/validate";

export type ProfileTab = {
  label: string;
  href: string;
  count?: string;
  /** Other paths this tab is current on (Following under Followers). */
  also?: string[];
  /** Also current on the pages below it (a list under Lists). */
  nested?: boolean;
  /** Hide this tab unless the user is already on its path. */
  onlyWhenCurrent?: boolean;
};

/**
 * Links styled as tabs, each its own URL, so they are navigation
 * (aria-current), not an in-page tab list: the profile's pages, and
 * (`variant="segmented"`) the two lists within one (Followers / Following).
 */
export function ProfileTabs({
  label,
  tabs,
  variant = "tabs",
}: {
  label: string;
  tabs: ProfileTab[];
  variant?: "tabs" | "segmented";
}) {
  const pathname = safeDecodePathname(usePathname()).toLowerCase();
  const current = (tab: ProfileTab) =>
    [tab.href, ...(tab.also ?? [])].some(
      (href) => safeDecodePathname(href).toLowerCase() === pathname,
    ) ||
    Boolean(tab.nested && pathname.startsWith(`${safeDecodePathname(tab.href).toLowerCase()}/`));
  const nav = useRef<HTMLElement>(null);
  // On a narrow screen the row scrolls sideways: keep the current tab in view
  // (opened from a link, a tab further along would be off-screen) and mark
  // overflow edges so CSS can fade tabs cleanly at the boundary.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the page changes
  useEffect(() => {
    const row = nav.current;
    if (!row) return;
    const syncOverflow = () => {
      const overflowStart = row.scrollLeft > 1;
      const overflowEnd = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
      if (overflowStart) row.setAttribute("data-overflow-start", "");
      else row.removeAttribute("data-overflow-start");
      if (overflowEnd) row.setAttribute("data-overflow-end", "");
      else row.removeAttribute("data-overflow-end");
    };
    const tab = row.querySelector<HTMLElement>('[aria-current="page"]');
    if (tab && row.scrollWidth > row.clientWidth) {
      const start =
        tab.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
      const end = start + tab.offsetWidth;
      if (start < row.scrollLeft) row.scrollLeft = start;
      else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth;
    }
    syncOverflow();
    row.addEventListener("scroll", syncOverflow, { passive: true });
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncOverflow) : null;
    observer?.observe(row);
    return () => {
      row.removeEventListener("scroll", syncOverflow);
      observer?.disconnect();
    };
  }, [pathname]);
  const visibleTabs = tabs.filter((tab) => !tab.onlyWhenCurrent || current(tab));
  return (
    <nav
      ref={nav}
      aria-label={label}
      className={variant === "tabs" ? "profile-tabs" : "segmented-links"}
    >
      {/* A tab's page loads when the pointer or focus is on it, not with
          this one: eight tabs' worth of lists would compete with the page. */}
      {visibleTabs.map((tab) => (
        <IntentLink
          key={tab.href}
          href={tab.href}
          scroll={false}
          className={variant === "tabs" ? "profile-tab" : "segmented-link"}
          pendingLook="current"
          aria-current={current(tab) ? "page" : undefined}
          onClick={(event) => {
            if (
              event.defaultPrevented ||
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            ) {
              return;
            }
            if (safeDecodePathname(tab.href).toLowerCase() !== pathname) {
              suppressNextScrollToTop(tab.href);
            }
          }}
        >
          {tab.label}
          {tab.count !== undefined && <span className="profile-tab-count">{tab.count}</span>}
        </IntentLink>
      ))}
    </nav>
  );
}

/**
 * Segmented links while their page loads: the same control, with the labels
 * (the current one marked) but no links yet, so it doesn't move or flicker.
 */
export function SegmentedLinksSkeleton({ labels, current }: { labels: string[]; current: string }) {
  return (
    <div className="segmented-links" aria-hidden>
      {labels.map((label) => (
        <span
          key={label}
          className="segmented-link"
          aria-current={label === current ? "page" : undefined}
        >
          {label}
        </span>
      ))}
    </div>
  );
}

type RouteTabDef = {
  readonly label: string;
  readonly path: string;
  readonly also?: readonly string[];
  readonly nested?: boolean;
  readonly onlyWhenCurrent?: boolean;
};

/**
 * Build a same-origin tab base path from the raw, undecoded pathname segments.
 * Keeping segments undecoded (and escaping any raw backslash) prevents crafted
 * paths like `/%5Cevil.com` from turning tab hrefs into `/\evil.com/...`, which
 * browsers resolve to `https://evil.com/...`.
 */
export function routeTabsBase(rawPathname: string, baseSegments: number): string {
  const segments = rawPathname
    .split("/")
    .filter(Boolean)
    .slice(0, baseSegments)
    .map((segment) => segment.replace(/\\/g, "%5C"));
  return segments.length > 0 ? `/${segments.join("/")}` : "";
}

/**
 * Tabs whose links are built from the URL's leading `baseSegments` segments
 * (1 for `/[actor]`, 3 for `/[actor]/project/[rkey]` or `/[actor]/activity/[rkey]`).
 * Reading `usePathname()` on the client lets clickable tabs render immediately
 * in the App Shell before the server responds, and keeps their links in sync
 * after `ProfileAddress` updates the URL via `history.replaceState`.
 */
export function RouteTabs({
  label,
  baseSegments,
  tabs,
}: {
  label: string;
  baseSegments: number;
  tabs: readonly RouteTabDef[];
}) {
  const base = routeTabsBase(usePathname(), baseSegments);
  return (
    <ProfileTabs
      label={label}
      tabs={tabs.map((tab) => ({
        label: tab.label,
        href: `${base}${tab.path}` || "/",
        also: tab.also?.map((sub) => `${base}${sub}` || "/"),
        nested: tab.nested,
        onlyWhenCurrent: tab.onlyWhenCurrent,
      }))}
    />
  );
}

/** Tabs while their links load: the labels in place, no links yet. */
export function ProfileTabsSkeleton({ labels }: { labels: string[] }) {
  return (
    <div className="profile-tabs" aria-hidden>
      {labels.map((label) => (
        <span key={label} className="profile-tab">
          {label}
        </span>
      ))}
    </div>
  );
}
