"use client";

// The account menu, where you switch identity and sign out, for each screen
// size.

import {
  Avatar,
  Dialog,
  Eyebrow,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  CircleHelp,
  LogIn,
  LogOut,
  MessageSquare,
  Plus,
  Profile,
  Settings,
} from "@hypercerts-org/ui-react/icons";
import { usePrefetchQuery, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ActorName, toAvatarProps } from "@/components/accounts/actor";
import { SignInButton } from "@/components/accounts/sign-in-button";
import { SignOutForm } from "@/components/accounts/sign-out-form";
import { SwitchedToast, type SwitchIdentity } from "@/components/accounts/switched-toast";
import { useFeedbackDialog } from "@/components/layout/feedback-dialog";
import { CloseOnRouteChange } from "@/components/ui/close-on-route-change";
import { LinkPending } from "@/components/ui/link-pending";
import { getWorkspaceSettingsItem } from "@/components/workspace/workspace-sections";
import { useActAs } from "@/hooks/use-act-as";
import { getActorName } from "@/lib/format";
import {
  getActorHref,
  getGroupSettingsHref,
  getSettingsSection,
  getWorkspaceHref,
  getWorkspaceSection,
  SETTINGS_PATH,
  WORKSPACE_PATH,
} from "@/lib/navigation/routes";
import { getMyOrganizationsQueryOptions } from "@/lib/query-keys";
import type { Did } from "@/lib/records/identifiers";
import { decodePathname } from "@/lib/records/validate";

/** The signed-in account, as the header shows it. */
export type Account = Identity & {
  /** The organization this browser acts as, or null for the account itself. */
  actingAs: Identity | null;
  /** True when the active identity is a CGS group (used to pick group vs. personal Settings). */
  isGroup?: boolean;
};

// Account -------------------------------------------------------------------

/**
 * Your organizations for the "Act as" list. The account control prefetches
 * them when it mounts (usePrefetchQuery), so the list is there when the menu
 * opens instead of loading in; kept for five minutes like the server's cache.
 */
function useOrganizations() {
  return useQuery(getMyOrganizationsQueryOptions());
}

/** Starts loading your organizations as soon as the account control shows. */
function usePrefetchOrganizations() {
  usePrefetchQuery(getMyOrganizationsQueryOptions());
}

/** An identity you can act as: you, or an organization you belong to. */
type Identity = SwitchIdentity;

/** Whom the header shows: the organization you act as, or you. */
function getCurrentIdentity(account: Account): Identity {
  return account.actingAs ?? account;
}

/** "@you", or "via @you" while acting as an organization. */
function getByline(account: Account): string | null {
  const you = account.handle
    ? `@${account.handle}`
    : account.actingAs
      ? getActorName(account)
      : null;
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
  // Track the active switch toast so a fresh ID is used on Undo or another switch
  // (Sonner defers dismiss() to rAF, so reusing a custom toast's ID keeps its jsx stuck).
  const activeToastRef = useRef<string | number | undefined>(undefined);
  // The action answers before the page re-rendered as the new identity
  // arrives, seconds later on a slow page, and until then the page shows and
  // acts as the old one. So the switch is announced once `account`, rendered
  // with that page, has it.
  const [pending, setPending] = useState<{ did: Did; announce: () => void } | null>(null);
  const shown = getCurrentIdentity(account).did;
  useEffect(() => {
    if (!pending || pending.did !== shown) return;
    setPending(null);
    pending.announce();
  }, [pending, shown]);

  const livePathname = () => decodePathname(window.location.pathname);

  // To the same section of the other workspace (Members ↔ Groups).
  const toWorkspace = (did: Did) => {
    const section = getWorkspaceSection(livePathname());
    const isPersonal = did === account.did;
    const nextSection =
      isPersonal && section === "/members"
        ? "/groups"
        : !isPersonal && section === "/groups"
          ? "/members"
          : section;
    router.push(`${getWorkspaceHref(did)}${nextSection}`);
  };

  // To the target account's settings, keeping /appearance when switching back to personal.
  const toSettings = (did: Did) => {
    const section = getSettingsSection(livePathname());
    if (did === account.did) {
      const nextSection = section === "/appearance" ? section : "";
      router.push(`/settings${nextSection}`);
      return;
    }
    router.push(getGroupSettingsHref(did));
  };

  const announce = (target: Identity, previous: Identity | null, id: string | number) => {
    if (!previous) {
      toast(`Switched back to ${getActorName(target)}`, { id });
      return;
    }
    const inWorkspace = WORKSPACE_PATH.test(livePathname());
    toast.custom(
      (shownId) => (
        <SwitchedToast
          identity={target}
          self={target.did === account.did}
          onDismiss={() => toast.dismiss(shownId)}
          onWorkspace={
            inWorkspace
              ? undefined
              : () => {
                  toast.dismiss(shownId);
                  toWorkspace(target.did);
                }
          }
          onUndo={() => {
            toast.dismiss(shownId);
            switchTo(previous, null);
          }}
        />
      ),
      // Long enough to reach Undo; Sonner pauses it while hovered or focused.
      { id, duration: 10_000 },
    );
  };

  const switchTo = (target: Identity, previous: Identity | null) =>
    startTransition(async () => {
      if (activeToastRef.current !== undefined) {
        toast.dismiss(activeToastRef.current);
      }
      const activeId = toast.loading(`Switching to ${getActorName(target)}…`);
      activeToastRef.current = activeId;
      if (!(await actAs(target.did, getActorName(target)))) {
        toast.dismiss(activeId);
        return;
      }
      const path = livePathname();
      if (WORKSPACE_PATH.test(path)) toWorkspace(target.did);
      else if (SETTINGS_PATH.test(path)) toSettings(target.did);
      setPending({ did: target.did, announce: () => announce(target, previous, activeId) });
    });

  return (target: Identity) => switchTo(target, getCurrentIdentity(account));
}

// The account menu: "Act as" (you, then every organization you belong to,
// then New group) and "Signed in as" (another sign-in, sign out).

/** "You · @handle", "Owner · @handle": the note, then the handle if there is one. */
function formatIdentityNote(note: string, handle: string | null): string {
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
        <Avatar {...toAvatarProps(identity)} />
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
  const activeDid = getCurrentIdentity(account).did;
  const you: Identity = account;
  return (
    <>
      <Eyebrow id={labelId} className="menu-label">
        Act as
      </Eyebrow>
      <ul className="menu-list" aria-labelledby={labelId}>
        <ActAsRow
          identity={you}
          secondary={formatIdentityNote("You", account.handle)}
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
              secondary={formatIdentityNote(organization.roleLabel, organization.handle)}
              active={activeDid === organization.did}
              onSwitch={onSwitch}
            />
          ))
        )}
        <li>
          <Link
            href={`${getWorkspaceHref(account.did)}/groups/new`}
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
  showAccountLinks = false,
  onFeedback,
}: {
  account: Account;
  onNavigate: () => void;
  onSwitch: (target: Identity) => void;
  /** Shown on tablet/phone where the desktop sidebar's Profile, Settings, and Help links aren't visible. */
  showAccountLinks?: boolean;
  onFeedback?: () => void;
}) {
  const youId = useId();
  const activeIdentity = getCurrentIdentity(account);
  const settingsHref = getWorkspaceSettingsItem({
    did: activeIdentity.did,
    isGroup: Boolean(account.isGroup ?? account.actingAs),
  }).href;
  const profileHref = getActorHref(activeIdentity);

  const closeIfHere = (href: string) => () => {
    if (decodePathname(window.location.pathname) === href) onNavigate();
  };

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
      {showAccountLinks && (
        <>
          <hr className="menu-separator" />
          <ul className="menu-list">
            <li>
              <Link href={profileHref} className="menu-row" onClick={closeIfHere(profileHref)}>
                <Profile size={16} aria-hidden />
                <span className="menu-row-text">View profile</span>
                <LinkPending look="dim" />
              </Link>
            </li>
            <li>
              <Link href={settingsHref} className="menu-row" onClick={closeIfHere(settingsHref)}>
                <Settings size={16} aria-hidden />
                <span className="menu-row-text">Settings</span>
                <LinkPending look="dim" />
              </Link>
            </li>
          </ul>
          <hr className="menu-separator" />
          <ul className="menu-list">
            {onFeedback && (
              <li>
                <button
                  type="button"
                  className="menu-row"
                  onClick={() => {
                    onNavigate();
                    onFeedback();
                  }}
                >
                  <MessageSquare size={16} aria-hidden />
                  <span className="menu-row-text">Send feedback</span>
                </button>
              </li>
            )}
            <li>
              <Link href="/help" className="menu-row" onClick={closeIfHere("/help")}>
                <CircleHelp size={16} aria-hidden />
                <span className="menu-row-text">Help &amp; FAQ</span>
                <LinkPending look="dim" />
              </Link>
            </li>
          </ul>
        </>
      )}
      <hr className="menu-separator" />
      <Eyebrow as="p" id={youId} className="menu-label menu-label-signed-in">
        Signed in as <ActorName actor={account} className="menu-label-name" />
      </Eyebrow>
      <ul className="menu-list" aria-labelledby={youId}>
        <li>
          {/* A new sign-in ends this browser's session, so the row says so. */}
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
          <SignOutForm>
            <button type="submit" className="menu-row">
              <LogOut size={16} aria-hidden />
              Sign out
            </button>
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
      <Avatar key={identity.avatarUrl ?? identity.did} {...toAvatarProps(identity)} />
      <span className="account-avatar-marker" aria-hidden>
        <ChevronDown size={12} strokeWidth={2.5} />
      </span>
    </span>
  );
}

/** Tablet top bar's account popover (48rem–63.99rem). */
export function TabletAccountMenu({ account }: { account: Account }) {
  usePrefetchOrganizations();
  const switchTo = useSwitchActingAs(account);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const { openFeedback, feedbackDialog } = useFeedbackDialog();
  const identity = getCurrentIdentity(account);
  return (
    <>
      <CloseOnRouteChange open={open} onClose={close} />
      <Popover kind="navigation" open={open} onOpenChange={setOpen} className="desktop-only">
        <PopoverTrigger
          className="account-button"
          data-organization={identity.isOrganization || undefined}
          aria-label={`${getActorName(identity)}, account menu`}
        >
          <AccountAvatar identity={identity} />
        </PopoverTrigger>
        <PopoverContent label="Account" align="end" className="menu-panel">
          <AccountMenuContent
            account={account}
            onNavigate={close}
            onSwitch={switchTo}
            showAccountLinks
            onFeedback={openFeedback}
          />
        </PopoverContent>
      </Popover>
      {feedbackDialog}
    </>
  );
}

/** Phone floating dock's 5th item: active avatar (round personal / square org) + floating Account menu. */
export function DockAccountButton({ account }: { account: Account }) {
  usePrefetchOrganizations();
  const switchTo = useSwitchActingAs(account);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const { openFeedback, feedbackDialog } = useFeedbackDialog();
  const identity = getCurrentIdentity(account);
  return (
    <>
      <CloseOnRouteChange open={open} onClose={close} />
      <button
        type="button"
        className="bottom-nav-item"
        data-organization={identity.isOrganization || undefined}
        aria-label={`${getActorName(identity)}, account menu`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Avatar
          key={identity.avatarUrl ?? identity.did}
          {...toAvatarProps(identity)}
          size="sm"
          className="bottom-nav-avatar"
        />
      </button>
      <Dialog open={open} onClose={close} title="Account" size="sm" className="dock-popover">
        <AccountMenuContent
          account={account}
          onNavigate={close}
          onSwitch={switchTo}
          showAccountLinks
          onFeedback={openFeedback}
        />
      </Dialog>
      {feedbackDialog}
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
  const identity = getCurrentIdentity(account);
  const subline = getByline(account);
  return (
    <Popover
      kind="navigation"
      open={open}
      onOpenChange={setOpen}
      className="sidebar-account-popover"
    >
      <PopoverTrigger
        className="sidebar-account"
        aria-label={`${getActorName(identity)}, account menu`}
        data-tooltip={getActorName(identity)}
      >
        <Avatar
          key={identity.avatarUrl ?? identity.did}
          {...toAvatarProps(identity)}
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
