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
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  FolderOpen,
  Globe,
  LayoutGrid,
  LogIn,
  LogOut,
  type LucideIcon,
  MessageSquare,
  Newspaper,
  Plus,
  Settings,
  UserRound,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { type ActorLike, ActorName, avatarOf } from "@/components/actor";
import { LinkPending } from "@/components/link-pending";
import { SignInButton } from "@/components/sign-in-button";
import { SignOutForm } from "@/components/sign-out-form";
import { switchActingAs } from "@/lib/acting-as-actions";
import { nameOf } from "@/lib/format";
import { myOrganizationsQuery, queryKeys } from "@/lib/query-keys";
import {
  actorHref,
  groupSettingsHref,
  WORKSPACE_PATH,
  workspaceHref,
  workspaceSection,
} from "@/lib/routes";
import { safeDecodePathname } from "@/lib/validate";

const NewGroupDialog = dynamic(
  () => import("@/components/group-dialogs").then((m) => m.NewGroupDialog),
  { ssr: false },
);

/** The signed-in account, as the header shows it. */
export type Account = Identity & {
  /** The organization this browser acts as, or null for the account itself. */
  actingAs: Identity | null;
  /** Default domain for new group handles created from the account menu. */
  pdsDomain?: string;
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
    icon: Globe,
    isActive: under("/explore"),
  },
  {
    key: "apps",
    label: "Apps",
    href: "/apps",
    icon: LayoutGrid,
    isActive: under("/apps"),
  },
];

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
  return items.map((destination) => (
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
  ));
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
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const switchTo = useSwitchActingAs(account);
  return (
    <>
      <DesktopAccountMenu
        account={account}
        onSwitch={switchTo}
        onNewGroup={() => setNewGroupOpen(true)}
      />
      <PhoneAccountMenu
        account={account}
        onSwitch={switchTo}
        onNewGroup={() => setNewGroupOpen(true)}
      />
      {newGroupOpen && (
        <NewGroupDialog
          pdsDomain={account.pdsDomain}
          open={newGroupOpen}
          onOpenChange={setNewGroupOpen}
        />
      )}
    </>
  );
}

// Account -------------------------------------------------------------------

/**
 * Your organizations, loaded on first menu open (not on every page load), then
 * kept for five minutes like the server's cache of them.
 */
function useOrganizations(enabled: boolean) {
  return useQuery({ ...myOrganizationsQuery(), enabled });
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
  const queryClient = useQueryClient();
  const [, startTransition] = useTransition();

  const livePathname = () => safeDecodePathname(window.location.pathname);

  // To the same section of the other workspace.
  const toWorkspace = (did: string) =>
    router.push(`${workspaceHref(did)}${workspaceSection(livePathname())}`);

  const switchTo = (target: Identity, previous: Identity | null) =>
    startTransition(async () => {
      // A dropped connection rejects: the same toast, not the error page.
      const result = await switchActingAs(target.did).catch(() => null);
      if (!result?.ok) {
        toast.error(`Couldn't switch to ${nameOf(target)}. Try again.`);
        return;
      }
      void queryClient.resetQueries({ queryKey: queryKeys.likesAll });
      void queryClient.resetQueries({ queryKey: queryKeys.commentsAll });
      if (WORKSPACE_PATH.test(livePathname())) toWorkspace(target.did);
      if (!previous) {
        toast(`Switched back to ${nameOf(target)}`);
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
        { duration: 10_000 },
      );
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

// The account menu, after the staging redesign: "Act as" (you, then every
// organization you belong to, each with a gear to its settings, then New
// group) and "Signed in as" (your profile, another sign-in, feedback, sign out).

const FEEDBACK_URL = "https://github.com/hypercerts-org/certified-app/issues/new";

/** "You · @handle", "Owner · @handle": the note, then the handle if there is one. */
function rowSecondary(note: string, handle: string | null): string {
  return handle ? `${note} · @${handle}` : note;
}

function ActAsRow({
  identity,
  secondary,
  active,
  onSwitch,
  settings,
}: {
  identity: Identity;
  secondary: string;
  active: boolean;
  onSwitch: (target: Identity) => void;
  /** The account's settings, or null while it has none in this app. */
  settings: { href: string; label: string; onNavigate: () => void } | null;
}) {
  return (
    <li className="act-as-row">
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
      {settings && (
        <Link
          href={settings.href}
          className="act-as-settings"
          aria-label={settings.label}
          onClick={settings.onNavigate}
        >
          <Settings size={16} aria-hidden />
        </Link>
      )}
    </li>
  );
}

/** You, then every organization you belong to; the current one checked. */
function ActAsList({
  account,
  enabled,
  onSwitch,
  onNavigate,
  onNewGroup,
}: {
  account: Account;
  enabled: boolean;
  onSwitch: (target: Identity) => void;
  onNavigate: () => void;
  onNewGroup: () => void;
}) {
  const labelId = useId();
  const organizations = useOrganizations(enabled);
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
          settings={{ href: "/settings", label: "Your settings", onNavigate }}
        />
        {organizations.isPending ? (
          <li className="menu-row">
            <Skeleton variant="text" lines={2} />
          </li>
        ) : organizations.isError ? (
          <li className="menu-row">
            <Text size="body-sm" tone="muted">
              Your groups can't be loaded right now.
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
              settings={{
                href: groupSettingsHref(organization.did),
                label: `${nameOf(organization)} settings`,
                onNavigate,
              }}
            />
          ))
        )}
        <li>
          <button type="button" className="menu-row" onClick={onNewGroup}>
            <Plus size={16} aria-hidden />
            New group
          </button>
        </li>
      </ul>
    </>
  );
}

function AccountMenuContent({
  account,
  open,
  onNavigate,
  onSwitch,
  onNewGroup,
}: {
  account: Account;
  open: boolean;
  onNavigate: () => void;
  onSwitch: (target: Identity) => void;
  onNewGroup: () => void;
}) {
  const youId = useId();
  // Your profile: the "Signed in as" part is about you, whoever you act as.
  const profileHref = account.handle ? `/${account.handle}` : actorHref(account.did);
  return (
    <div className="menu-list">
      <ActAsList
        account={account}
        enabled={open}
        onNavigate={onNavigate}
        onNewGroup={() => {
          onNavigate();
          onNewGroup();
        }}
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
          <Link href={profileHref} className="menu-row" onClick={onNavigate}>
            <UserRound size={16} aria-hidden />
            View profile
          </Link>
        </li>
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
          <a
            href={FEEDBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="menu-row"
            onClick={onNavigate}
          >
            <MessageSquare size={16} aria-hidden />
            Send feedback
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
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
  onNewGroup,
}: {
  account: Account;
  onSwitch: (target: Identity) => void;
  onNewGroup: () => void;
}) {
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
          open={open}
          onNavigate={() => setOpen(false)}
          onSwitch={onSwitch}
          onNewGroup={onNewGroup}
        />
      </PopoverContent>
    </Popover>
  );
}

function PhoneAccountMenu({
  account,
  onSwitch,
  onNewGroup,
}: {
  account: Account;
  onSwitch: (target: Identity) => void;
  onNewGroup: () => void;
}) {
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
          open={open}
          onNavigate={() => setOpen(false)}
          onSwitch={onSwitch}
          onNewGroup={onNewGroup}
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
  const [open, setOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const switchTo = useSwitchActingAs(account);
  const identity = current(account);
  const subline = byline(account);
  return (
    <>
      <Popover
        kind="navigation"
        open={open}
        onOpenChange={setOpen}
        className="sidebar-account-popover"
      >
        <PopoverTrigger
          className="sidebar-account"
          aria-label={`${nameOf(identity)}, account menu`}
        >
          <Avatar key={identity.avatarUrl ?? identity.did} {...avatarOf(identity)} />
          <span className="sidebar-account-text">
            <ActorName actor={identity} className="sidebar-account-name" />
            {subline && <span className="sidebar-account-handle">{subline}</span>}
          </span>
          <ChevronsUpDown size={16} aria-hidden className="sidebar-account-chevron" />
        </PopoverTrigger>
        <PopoverContent label="Account" align="start" className="menu-panel">
          <AccountMenuContent
            account={account}
            open={open}
            onNavigate={() => setOpen(false)}
            onSwitch={switchTo}
            onNewGroup={() => setNewGroupOpen(true)}
          />
        </PopoverContent>
      </Popover>
      {newGroupOpen && (
        <NewGroupDialog
          pdsDomain={account.pdsDomain}
          open={newGroupOpen}
          onOpenChange={setNewGroupOpen}
        />
      )}
    </>
  );
}
