"use client";

import {
  Avatar,
  BottomSheet,
  Button,
  Eyebrow,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { usePrefetchQuery, useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  Compass,
  FolderOpen,
  LayoutGrid,
  LogIn,
  LogOut,
  type LucideIcon,
  Network,
  Newspaper,
  Plus,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { type ActorLike, ActorName, avatarOf } from "@/components/actor";
import { LinkPending } from "@/components/link-pending";
import { SignInButton } from "@/components/sign-in-button";
import { SignOutForm } from "@/components/sign-out-form";
import { nameOf } from "@/lib/format";
import { myOrganizationsQuery } from "@/lib/query-keys";
import {
  groupSettingsHref,
  SETTINGS_PATH,
  settingsSection,
  WORKSPACE_PATH,
  workspaceHref,
  workspaceSection,
} from "@/lib/routes";
import { useActAs } from "@/lib/use-act-as";
import { safeDecodePathname } from "@/lib/validate";

/** The signed-in account, as the header shows it. */
export type Account = Identity & {
  /** The organization this browser acts as, or null for the account itself. */
  actingAs: Identity | null;
};

// The app's destinations, in the order every navigation surface uses:
// Workspace (what you and your organizations manage), Network (everyone's
// work) and Apps (other apps that work with the same account). Profile and
// Settings live in the account menu. Network has one page so far, Explore;
// it becomes a menu of its pages when Feed, Map and the others arrive.

type Destination = {
  key: "workspace" | "feed" | "network" | "apps";
  label: string;
  href: string;
  icon: LucideIcon;
  isActive: (pathname: string) => boolean;
};

const under = (base: string) => (pathname: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

const NETWORK_PAGES: readonly {
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  isActive: (pathname: string) => boolean;
}[] = [
  {
    label: "Explore",
    description: "Projects and accounts",
    href: "/explore",
    icon: Compass,
    isActive: under("/explore"),
  },
  {
    label: "Graph",
    description: "Endorsements and badges",
    href: "/graph",
    icon: Network,
    isActive: under("/graph"),
  },
];

const DESTINATIONS: readonly Destination[] = [
  {
    key: "workspace",
    label: "Workspace",
    href: "/workspace",
    icon: FolderOpen,
    isActive: (pathname) => WORKSPACE_PATH.test(pathname),
  },
  {
    key: "feed",
    label: "Feed",
    href: "/feed",
    icon: Newspaper,
    isActive: under("/feed"),
  },
  {
    key: "network",
    label: "Network",
    href: "/explore",
    icon: Compass,
    isActive: (pathname) => NETWORK_PAGES.some((page) => page.isActive(pathname)),
  },
  {
    key: "apps",
    label: "Apps",
    href: "/apps",
    icon: LayoutGrid,
    isActive: under("/apps"),
  },
];

function NetworkMenuList({
  pathname,
  onNavigate,
}: {
  pathname: string | null;
  onNavigate: () => void;
}) {
  return (
    <ul className="menu-list">
      {NETWORK_PAGES.map((page) => {
        const active = pathname !== null && page.isActive(pathname);
        return (
          <li key={page.href}>
            <Link
              prefetch
              href={page.href}
              className="menu-row"
              aria-current={active ? "page" : undefined}
              onClick={onNavigate}
            >
              <page.icon size={16} strokeWidth={active ? 2 : 1.5} aria-hidden />
              <span className="menu-row-text">
                <span>{page.label}</span>
                <Text as="span" size="body-sm" tone="muted">
                  {page.description}
                </Text>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function NetworkDestinationMenu({
  destination,
  variant,
  pathname,
}: {
  destination: Destination;
  variant: Variant;
  pathname: string | null;
}) {
  const [open, setOpen] = useState(false);
  const active = pathname !== null && destination.isActive(pathname);

  if (variant === "bottom") {
    return (
      <>
        <button
          type="button"
          className="bottom-nav-item"
          aria-current={active ? "page" : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <destination.icon size={22} strokeWidth={1.5} aria-hidden />
          {destination.label}
        </button>
        <BottomSheet open={open} onClose={() => setOpen(false)} title="Network">
          <NetworkMenuList pathname={pathname} onNavigate={() => setOpen(false)} />
        </BottomSheet>
      </>
    );
  }

  return (
    <Popover kind="navigation" open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="nav-link" aria-current={active ? "page" : undefined}>
        <destination.icon size={18} strokeWidth={1.5} aria-hidden />
        {destination.label}
        <ChevronDown size={14} aria-hidden />
      </PopoverTrigger>
      <PopoverContent label="Network" align="start" className="menu-panel">
        <NetworkMenuList pathname={pathname} onNavigate={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

function useDecodedPathname() {
  return safeDecodePathname(usePathname());
}

type Variant = "top" | "bottom";

function DestinationLinks({
  items,
  variant,
  pathname,
}: {
  items: readonly Destination[];
  variant: Variant;
  pathname: string | null;
}) {
  return items.map((destination) =>
    destination.key === "network" ? (
      <NetworkDestinationMenu
        key={destination.key}
        destination={destination}
        variant={variant}
        pathname={pathname}
      />
    ) : (
      <Link
        prefetch
        key={destination.key}
        href={destination.href}
        className={variant === "top" ? "nav-link" : "bottom-nav-item"}
        aria-current={pathname !== null && destination.isActive(pathname) ? "page" : undefined}
      >
        <destination.icon size={variant === "top" ? 18 : 22} strokeWidth={1.5} aria-hidden />
        {destination.label}
        <LinkPending />
      </Link>
    ),
  );
}

function DestinationLinksHere(props: { items: readonly Destination[]; variant: Variant }) {
  return <DestinationLinks {...props} pathname={useDecodedPathname()} />;
}

/**
 * Some of the app's destinations, as top bar links or phone tab bar items.
 * The page marks its own once the path is read; until then (prerendering)
 * the same links show, none marked, so nothing moves. site-header.tsx places
 * the signed-in-only ones (Workspace) behind the sign-in check, and the rest
 * at once.
 */
export function Destinations({
  variant,
  only,
}: {
  variant: Variant;
  only: readonly Destination["key"][];
}) {
  const items = DESTINATIONS.filter((destination) => only.includes(destination.key));
  return (
    <Suspense fallback={<DestinationLinks items={items} variant={variant} pathname={null} />}>
      <DestinationLinksHere items={items} variant={variant} />
    </Suspense>
  );
}

/** The top bar's account menu (and, on phones, its sheet). */
export function HeaderAccountMenus({ account }: { account: Account }) {
  const switchTo = useSwitchActingAs(account);
  return (
    <>
      <DesktopAccountMenu account={account} onSwitch={switchTo} />
      <PhoneAccountMenu account={account} onSwitch={switchTo} />
    </>
  );
}

// Account -------------------------------------------------------------------

/**
 * Your organizations for the "Act as" list. The account control prefetches
 * them when it mounts (usePrefetchQuery), so the list is there when the menu
 * opens instead of loading in; kept for five minutes like the server's cache.
 */
function useOrganizations() {
  return useQuery(myOrganizationsQuery());
}

/** Starts loading your organizations as soon as the account control shows. */
function usePrefetchOrganizations() {
  usePrefetchQuery(myOrganizationsQuery());
}

/** An identity you can act as: you, or an organization you belong to. */
type Identity = ActorLike & { did: string };

/** Whom the header shows: the organization you act as, or you. */
function current(account: Account): Identity {
  return account.actingAs ?? account;
}

/** "@you", or "via @you" while acting as an organization. */
function byline(account: Account): string | null {
  const you = account.handle ? `@${account.handle}` : account.actingAs ? nameOf(account) : null;
  return account.actingAs && you ? `via ${you}` : you;
}

/**
 * Switches whom you act as, then says so in a toast with Go to workspace and
 * Undo. The Server Action refreshes the page, so it renders as the new
 * identity; on a workspace page, you move to the new identity's workspace.
 */
function useSwitchActingAs(account: Account) {
  const router = useRouter();
  const actAs = useActAs();
  const [, startTransition] = useTransition();
  // One toast per menu: "Switching to…", then the outcome in its place.
  const toastId = useId();
  // The action answers before the page re-rendered as the new identity
  // arrives, seconds later on a slow page, and until then the page shows and
  // acts as the old one. So the switch is announced once `account`, rendered
  // with that page, has it.
  const [pending, setPending] = useState<{ did: string; announce: () => void } | null>(null);
  const shown = current(account).did;
  useEffect(() => {
    if (!pending || pending.did !== shown) return;
    setPending(null);
    pending.announce();
  }, [pending, shown]);

  const livePathname = () => safeDecodePathname(window.location.pathname);

  // To the same section of the other workspace (Members ↔ Groups).
  const toWorkspace = (did: string) => {
    const section = workspaceSection(livePathname());
    const isPersonal = did === account.did;
    const nextSection =
      isPersonal && section === "/members"
        ? "/groups"
        : !isPersonal && section === "/groups"
          ? "/members"
          : section;
    router.push(`${workspaceHref(did)}${nextSection}`);
  };

  // To the target account's settings, keeping /appearance when switching back to personal.
  const toSettings = (did: string) => {
    const section = settingsSection(livePathname());
    if (did === account.did) {
      const nextSection = section === "/appearance" ? section : "";
      router.push(`/settings${nextSection}`);
      return;
    }
    router.push(groupSettingsHref(did));
  };

  const announce = (target: Identity, previous: Identity | null) => {
    if (!previous) {
      toast(`Switched back to ${nameOf(target)}`, { id: toastId });
      return;
    }
    toast.custom(
      (id) => (
        <SwitchedToast
          identity={target}
          self={target.did === account.did}
          onDismiss={() => toast.dismiss(id)}
          onWorkspace={() => {
            toast.dismiss(id);
            toWorkspace(target.did);
          }}
          onUndo={() => {
            toast.dismiss(id);
            switchTo(previous, null);
          }}
        />
      ),
      // Long enough to reach Undo; Sonner pauses it while hovered or focused.
      { id: toastId, duration: 10_000 },
    );
  };

  const switchTo = (target: Identity, previous: Identity | null) =>
    startTransition(async () => {
      toast.loading(`Switching to ${nameOf(target)}…`, { id: toastId });
      if (!(await actAs(target.did, nameOf(target)))) {
        toast.dismiss(toastId);
        return;
      }
      const path = livePathname();
      if (WORKSPACE_PATH.test(path)) toWorkspace(target.did);
      else if (SETTINGS_PATH.test(path)) toSettings(target.did);
      setPending({ did: target.did, announce: () => announce(target, previous) });
    });

  return (target: Identity) => switchTo(target, current(account));
}

function SwitchedToast({
  identity,
  self,
  onDismiss,
  onWorkspace,
  onUndo,
}: {
  identity: Identity;
  self: boolean;
  onDismiss: () => void;
  onWorkspace: () => void;
  onUndo: () => void;
}) {
  return (
    <div className="switch-toast">
      <div className="switch-toast-header">
        <Text as="span" tone="ink" className="switch-toast-title">
          Switched to <ActorName actor={identity} />
        </Text>
        <button
          type="button"
          className="switch-toast-close"
          aria-label="Dismiss"
          onClick={onDismiss}
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="switch-toast-body">
        <Avatar {...avatarOf(identity)} />
        <Text as="span" size="body-sm">
          {self ? "You're now acting as yourself." : `You're now acting as ${nameOf(identity)}.`}
        </Text>
      </div>
      <div className="switch-toast-actions">
        <Button size="sm" variant="primary" onClick={onWorkspace}>
          Go to workspace
        </Button>
        <Button size="sm" variant="secondary" onClick={onUndo}>
          Undo
        </Button>
      </div>
    </div>
  );
}

// The account menu: "Act as" (you, then every organization you belong to,
// then New group) and "Signed in as" (another sign-in, sign out).

/** "You · @handle", "Owner · @handle": the note, then the handle if there is one. */
function rowSecondary(note: string, handle: string | null): string {
  return handle ? `${note} · @${handle}` : note;
}

function ActAsRow({
  identity,
  secondary,
  active,
  onSwitch,
}: {
  identity: Identity;
  secondary: string;
  active: boolean;
  onSwitch: (target: Identity) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="menu-row"
        aria-current={active ? "true" : undefined}
        disabled={active}
        onClick={() => onSwitch(identity)}
      >
        <Avatar {...avatarOf(identity)} />
        <span className="menu-row-text">
          <Text as="span" tone="ink">
            <ActorName actor={identity} />
          </Text>
          <Text as="span" size="body-sm" tone="muted" className="ellipsis">
            {secondary}
          </Text>
        </span>
        {active && <Check size={16} aria-label="Current" />}
      </button>
    </li>
  );
}

/** You, then every organization you belong to; the current one checked. */
function ActAsList({
  account,
  onSwitch,
  onNavigate,
}: {
  account: Account;
  onSwitch: (target: Identity) => void;
  onNavigate: () => void;
}) {
  const labelId = useId();
  const organizations = useOrganizations();
  const activeDid = current(account).did;
  const you: Identity = account;
  return (
    <>
      <Eyebrow id={labelId} className="menu-label">
        Act as
      </Eyebrow>
      <ul className="menu-list" aria-labelledby={labelId}>
        <ActAsRow
          identity={you}
          secondary={rowSecondary("You", account.handle)}
          active={activeDid === account.did}
          onSwitch={onSwitch}
        />
        {organizations.isPending ? (
          <li className="menu-row">
            <Skeleton variant="text" lines={2} />
          </li>
        ) : organizations.isError ? (
          <li className="menu-row">
            <Text size="body-sm" tone="muted">
              Your organizations can&apos;t be loaded right now.
            </Text>
          </li>
        ) : (
          organizations.data.map((organization) => (
            <ActAsRow
              key={organization.did}
              identity={organization}
              secondary={rowSecondary(organization.roleLabel, organization.handle)}
              active={activeDid === organization.did}
              onSwitch={onSwitch}
            />
          ))
        )}
        <li>
          <Link
            href={`${workspaceHref(account.did)}/groups/new`}
            className="menu-row"
            onClick={onNavigate}
          >
            <Plus size={16} aria-hidden />
            New organization
          </Link>
        </li>
      </ul>
    </>
  );
}

function AccountMenuContent({
  account,
  onNavigate,
  onSwitch,
}: {
  account: Account;
  onNavigate: () => void;
  onSwitch: (target: Identity) => void;
}) {
  const youId = useId();
  return (
    <div className="menu-list">
      <ActAsList
        account={account}
        onNavigate={onNavigate}
        onSwitch={(target) => {
          onNavigate();
          onSwitch(target);
        }}
      />
      <hr className="menu-separator" />
      <Eyebrow as="p" id={youId} className="menu-label menu-label-signed-in">
        Signed in as <ActorName actor={account} className="menu-label-name" />
      </Eyebrow>
      <ul className="menu-list" aria-labelledby={youId}>
        <li>
          {/* A new sign-in replaces this browser's session (the callback
              ends the old one), so the row says so. */}
          <SignInButton anotherAccount returnTo="/" buttonClassName="menu-row">
            <LogIn size={16} aria-hidden />
            <span className="menu-row-text">
              <span>Sign in with another account</span>
              {account.handle && (
                <Text as="span" size="body-sm" tone="muted">
                  Signs you out of @{account.handle}
                </Text>
              )}
            </span>
          </SignInButton>
        </li>
        <li>
          <SignOutForm buttonClassName="menu-row">
            <LogOut size={16} aria-hidden />
            Sign out
          </SignOutForm>
        </li>
      </ul>
    </div>
  );
}

/** The avatar of whom you act as, with a small marker that it opens a menu. */
function AccountAvatar({ identity }: { identity: Identity }) {
  return (
    <span className="account-avatar">
      <Avatar key={identity.avatarUrl ?? identity.did} {...avatarOf(identity)} />
      <span className="account-avatar-marker" aria-hidden>
        <ChevronDown size={12} strokeWidth={2.5} />
      </span>
    </span>
  );
}

function DesktopAccountMenu({
  account,
  onSwitch,
}: {
  account: Account;
  onSwitch: (target: Identity) => void;
}) {
  usePrefetchOrganizations();
  const [open, setOpen] = useState(false);
  const identity = current(account);
  return (
    <Popover kind="navigation" open={open} onOpenChange={setOpen} className="desktop-only">
      <PopoverTrigger
        className="account-button"
        data-organization={identity.isOrganization || undefined}
        aria-label={`${nameOf(identity)}, account menu`}
      >
        <AccountAvatar identity={identity} />
      </PopoverTrigger>
      <PopoverContent label="Account" align="end" className="menu-panel">
        <AccountMenuContent
          account={account}
          onNavigate={() => setOpen(false)}
          onSwitch={onSwitch}
        />
      </PopoverContent>
    </Popover>
  );
}

function PhoneAccountMenu({
  account,
  onSwitch,
}: {
  account: Account;
  onSwitch: (target: Identity) => void;
}) {
  usePrefetchOrganizations();
  const [open, setOpen] = useState(false);
  const identity = current(account);
  return (
    <>
      <button
        type="button"
        className="account-button phone-only"
        data-organization={identity.isOrganization || undefined}
        aria-label={`${nameOf(identity)}, account menu`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <AccountAvatar identity={identity} />
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="Account">
        <AccountMenuContent
          account={account}
          onNavigate={() => setOpen(false)}
          onSwitch={onSwitch}
        />
      </BottomSheet>
    </>
  );
}

/**
 * The sidebar's account control: whom you act as (avatar, name and handle),
 * opening the same account menu as the top bar's avatar.
 */
export function SidebarAccountMenu({ account }: { account: Account }) {
  usePrefetchOrganizations();
  const [open, setOpen] = useState(false);
  const switchTo = useSwitchActingAs(account);
  const identity = current(account);
  const subline = byline(account);
  return (
    <Popover
      kind="navigation"
      open={open}
      onOpenChange={setOpen}
      className="sidebar-account-popover"
    >
      <PopoverTrigger
        className="sidebar-account"
        aria-label={`${nameOf(identity)}, account menu`}
        data-tooltip={nameOf(identity)}
      >
        <Avatar
          key={identity.avatarUrl ?? identity.did}
          {...avatarOf(identity)}
          size="sm"
          className="sidebar-account-avatar"
        />
        <span className="sidebar-account-text">
          <ActorName actor={identity} className="sidebar-account-name" />
          {subline && <span className="sidebar-account-handle">{subline}</span>}
        </span>
        <ChevronsUpDown size={16} aria-hidden className="sidebar-account-chevron" />
      </PopoverTrigger>
      <PopoverContent label="Account" align="start" className="menu-panel">
        <AccountMenuContent
          account={account}
          onNavigate={() => setOpen(false)}
          onSwitch={switchTo}
        />
      </PopoverContent>
    </Popover>
  );
}
