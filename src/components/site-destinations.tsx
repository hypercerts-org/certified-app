"use client";

import { Dialog, Popover, PopoverContent, PopoverTrigger, Text } from "@hypercerts-org/ui-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, Suspense, useState } from "react";
import { CloseOnRouteChange } from "@/components/close-on-route-change";
import {
  type CertifiedIcon,
  Check,
  ChevronDown,
  Explore,
  FolderOpen,
  Graph,
} from "@/components/icons";
import { LinkPending } from "@/components/link-pending";
import {
  APPS_PAGE,
  FEED_PAGE,
  NETWORK_PAGES,
  phoneHeaderTitle,
  type SitePage,
} from "@/components/site-sections";
import { Wordmark } from "@/components/wordmark";
import {
  isWorkspaceNavItemActive,
  workspaceNavItems,
  workspaceSettingsItem,
} from "@/components/workspace-sections";
import { SETTINGS_PATH, WORKSPACE_PATH } from "@/lib/routes";
import { safeDecodePathname } from "@/lib/validate";

// Top bar (48rem–63.99rem) and phone floating dock (< 48rem) navigation.
// Signed in, both surfaces share the desktop sidebar's 3 groups:
// Workspace (every workspace section + Settings), Network (Feed, Explore,
// Graph, Map), and Apps. Signed out, they keep the same 2 primary slots
// (Explore + Network menu with Graph & Map) and Apps so Suspense hydration
// never shifts dock slot counts and phone targets stay >= 44px.

type Variant = "top" | "bottom";

const SIGNED_IN_NETWORK_PAGES = [FEED_PAGE, ...NETWORK_PAGES] as const;
const EXPLORE_PAGE = NETWORK_PAGES[0];
const SIGNED_OUT_NETWORK_MENU_PAGES = NETWORK_PAGES.slice(1);

function useDecodedPathname() {
  return safeDecodePathname(usePathname());
}

/**
 * Phone top bar title: shows the current route's title so content starts
 * higher, falling back to the Certified.app wordmark on unrecognized routes.
 */
export function PhoneHeaderBrand() {
  return (
    <Suspense
      fallback={
        <Link href="/" className="brand phone-only" aria-label="Certified.app home">
          <Wordmark variant="certified-app" faded height={18} decorative />
        </Link>
      }
    >
      <PhoneHeaderBrandHere />
    </Suspense>
  );
}

function PhoneHeaderBrandHere() {
  const title = phoneHeaderTitle(useDecodedPathname());
  if (!title) {
    return (
      <Link href="/" className="brand phone-only" aria-label="Certified.app home">
        <Wordmark variant="certified-app" faded height={18} decorative />
      </Link>
    );
  }
  return <span className="phone-brand-title phone-only">{title}</span>;
}

/** Shared Popover (tablet) / floating Dialog (phone) shell for Workspace & Network menus. */
function DestinationMenu({
  label,
  icon: Icon,
  variant,
  active,
  renderContent,
}: {
  label: string;
  icon: CertifiedIcon;
  variant: Variant;
  active: boolean;
  renderContent: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const strokeWidth = active ? 2 : 1.5;

  if (variant === "bottom") {
    return (
      <>
        <CloseOnRouteChange open={open} onClose={close} />
        <button
          type="button"
          className="bottom-nav-item"
          aria-label={label}
          aria-current={active ? "page" : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Icon size={20} strokeWidth={strokeWidth} aria-hidden />
        </button>
        <Dialog open={open} onClose={close} title={label} size="sm" className="dock-popover">
          {renderContent(close)}
        </Dialog>
      </>
    );
  }

  return (
    <>
      <CloseOnRouteChange open={open} onClose={close} />
      <Popover kind="navigation" open={open} onOpenChange={setOpen}>
        <PopoverTrigger className="nav-link" aria-current={active ? "page" : undefined}>
          <Icon size={18} strokeWidth={strokeWidth} aria-hidden />
          {label}
          <ChevronDown size={14} aria-hidden />
        </PopoverTrigger>
        <PopoverContent label={label} align="start" className="menu-panel">
          {renderContent(close)}
        </PopoverContent>
      </Popover>
    </>
  );
}

function WorkspaceMenuList({
  did,
  isGroup,
  pathname,
  onNavigate,
}: {
  did: string;
  isGroup: boolean;
  pathname: string | null;
  onNavigate: () => void;
}) {
  const sections = workspaceNavItems({ did, isGroup, includeSettings: false });
  const settings = workspaceSettingsItem({ did, isGroup });
  const renderRow = (item: (typeof sections)[number]) => {
    const active = pathname !== null && isWorkspaceNavItemActive(item, pathname);
    const Icon = item.icon;
    return (
      <li key={item.href}>
        <Link
          prefetch
          href={item.href}
          className="menu-row"
          aria-current={active ? "page" : undefined}
          onClick={!pathname || pathname === item.href ? onNavigate : undefined}
        >
          <Icon size={16} strokeWidth={active ? 2 : 1.5} aria-hidden />
          <span className="menu-row-text">{item.label}</span>
          {active && <Check size={16} aria-hidden />}
          <LinkPending />
        </Link>
      </li>
    );
  };
  return (
    <div className="menu-list">
      <ul className="menu-list">{sections.map(renderRow)}</ul>
      <hr className="menu-separator" />
      <ul className="menu-list">{renderRow(settings)}</ul>
    </div>
  );
}

function NetworkMenuList({
  pages,
  pathname,
  onNavigate,
}: {
  pages: readonly (SitePage & { readonly description: string })[];
  pathname: string | null;
  onNavigate: () => void;
}) {
  return (
    <ul className="menu-list">
      {pages.map((page) => {
        const active = pathname !== null && page.isActive(pathname);
        return (
          <li key={page.href}>
            <Link
              prefetch
              href={page.href}
              className="menu-row"
              aria-current={active ? "page" : undefined}
              onClick={!pathname || pathname === page.href ? onNavigate : undefined}
            >
              <page.icon size={16} strokeWidth={active ? 2 : 1.5} aria-hidden />
              <span className="menu-row-text">
                <span>{page.label}</span>
                <Text as="span" size="body-sm" tone="muted">
                  {page.description}
                </Text>
              </span>
              {active && <Check size={16} aria-hidden />}
              <LinkPending />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SignedInPrimaryView({
  variant,
  did,
  isGroup,
  pathname,
}: {
  variant: Variant;
  did: string;
  isGroup: boolean;
  pathname: string | null;
}) {
  const workspaceActive =
    pathname !== null && (WORKSPACE_PATH.test(pathname) || SETTINGS_PATH.test(pathname));
  const networkActive =
    pathname !== null && SIGNED_IN_NETWORK_PAGES.some((page) => page.isActive(pathname));

  return (
    <>
      <DestinationMenu
        label="Workspace"
        icon={FolderOpen}
        variant={variant}
        active={workspaceActive}
        renderContent={(close) => (
          <WorkspaceMenuList did={did} isGroup={isGroup} pathname={pathname} onNavigate={close} />
        )}
      />
      <DestinationMenu
        label="Network"
        icon={Explore}
        variant={variant}
        active={networkActive}
        renderContent={(close) => (
          <NetworkMenuList pages={SIGNED_IN_NETWORK_PAGES} pathname={pathname} onNavigate={close} />
        )}
      />
    </>
  );
}

function SignedInPrimaryHere(props: { variant: Variant; did: string; isGroup: boolean }) {
  return <SignedInPrimaryView {...props} pathname={useDecodedPathname()} />;
}

/** Signed-in primary groups (Workspace menu + Network menu), matching the desktop sidebar. */
export function SignedInPrimaryDestinations(props: {
  variant: Variant;
  did: string;
  isGroup: boolean;
}) {
  return (
    <Suspense fallback={<SignedInPrimaryView {...props} pathname={null} />}>
      <SignedInPrimaryHere {...props} />
    </Suspense>
  );
}

function DirectLink({
  page,
  variant,
  pathname,
}: {
  page: SitePage;
  variant: Variant;
  pathname: string | null;
}) {
  const active = pathname !== null && page.isActive(pathname);
  const Icon = page.icon;
  return (
    <Link
      prefetch
      href={page.href}
      className={variant === "top" ? "nav-link" : "bottom-nav-item"}
      aria-label={variant === "bottom" ? page.label : undefined}
      aria-current={active ? "page" : undefined}
    >
      <Icon size={variant === "bottom" ? 20 : 18} strokeWidth={active ? 2 : 1.5} aria-hidden />
      {variant === "top" && <span>{page.label}</span>}
      <LinkPending />
    </Link>
  );
}

function SignedOutPrimaryView({
  variant,
  pathname,
}: {
  variant: Variant;
  pathname: string | null;
}) {
  const viewsActive =
    pathname !== null && SIGNED_OUT_NETWORK_MENU_PAGES.some((page) => page.isActive(pathname));
  return (
    <>
      <DirectLink page={EXPLORE_PAGE} variant={variant} pathname={pathname} />
      <DestinationMenu
        label="Network"
        icon={Graph}
        variant={variant}
        active={viewsActive}
        renderContent={(close) => (
          <NetworkMenuList
            pages={SIGNED_OUT_NETWORK_MENU_PAGES}
            pathname={pathname}
            onNavigate={close}
          />
        )}
      />
    </>
  );
}

function SignedOutPrimaryHere({ variant }: { variant: Variant }) {
  return <SignedOutPrimaryView variant={variant} pathname={useDecodedPathname()} />;
}

/** Signed-out primary links (Explore + Network menu for Graph & Map), matching signed-in's 2-slot width. */
export function SignedOutPrimaryDestinations({ variant }: { variant: Variant }) {
  return (
    <Suspense fallback={<SignedOutPrimaryView variant={variant} pathname={null} />}>
      <SignedOutPrimaryHere variant={variant} />
    </Suspense>
  );
}

function AppsDestinationHere({ variant }: { variant: Variant }) {
  return <DirectLink page={APPS_PAGE} variant={variant} pathname={useDecodedPathname()} />;
}

/** Connected Apps destination link, always rendered in slot 3. */
export function AppsDestination({ variant }: { variant: Variant }) {
  return (
    <Suspense fallback={<DirectLink page={APPS_PAGE} variant={variant} pathname={null} />}>
      <AppsDestinationHere variant={variant} />
    </Suspense>
  );
}
