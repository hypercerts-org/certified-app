"use client";

// The profile header's actions and tabs: the client-side pieces.

import {
  Button,
  Menu,
  MenuButton,
  MenuContent,
  MenuItem,
  MenuTrigger,
} from "@hypercerts-org/ui-react";
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  ListPlus,
  Pencil,
  ThumbsUp,
  UserPlus,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Suspense, use, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { AddToListDialog } from "@/components/add-to-list-dialog";
import { IntentLink } from "@/components/intent-link";
import { LinkPending } from "@/components/link-pending";
import * as endorsementActions from "@/lib/hypercerts/endorsement-actions";
import * as followActions from "@/lib/hypercerts/follow-actions";
import type { EndorsementRef, FollowRef } from "@/lib/hypercerts/views";
import { signInHref } from "@/lib/validate";

/** Copies `text`, and says so (or that it failed) in a toast. */
export async function copyToClipboard(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
  } catch {
    toast.error(`${what} couldn't be copied`);
  }
}

/**
 * Shares a page's address: the system share sheet where there is one
 * (phones), otherwise a copy to the clipboard.
 */
export function ShareButton({
  path,
  title,
  what = "Profile link",
}: {
  path: string;
  title: string;
  what?: string;
}) {
  const share = async () => {
    // If ProfileAddress updated a DID URL to its handle via history.replaceState,
    // share the canonical handle address rather than the original DID path.
    const currentActor =
      what === "Profile link" ? window.location.pathname.split("/").filter(Boolean)[0] : undefined;
    const target = currentActor ? `/${currentActor}` : path;
    const url = new URL(target, window.location.origin).href;
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
      } catch {
        // Closing the share sheet rejects too: nothing to report.
      }
      return;
    }
    await copyToClipboard(url, what);
  };
  return (
    <Button variant="secondary" size="sm" onClick={share}>
      <Link2 size={16} aria-hidden />
      Share
    </Button>
  );
}

/** The action's answer was lost: the change may or may not have been made. */
const lost = (action: "follow" | "unfollow" | "endorse" | "unendorse") =>
  ({
    ok: false,
    message:
      action === "unendorse"
        ? "We couldn't confirm revoking the endorsement. Reload to check."
        : `We couldn't confirm the ${action === "endorse" ? "endorsement" : action}. Reload to check.`,
  }) as const;

/**
 * A record the page passes as it is, or still on its way (a promise the
 * server streams in, so the button doesn't wait for it).
 */
type Streamed<T> = T | Promise<T>;

const isPromise = <T,>(value: Streamed<T>): value is Promise<T> =>
  typeof (value as Promise<T> | null)?.then === "function";

type ToggleConfig<T extends { uri: string }> = {
  inactiveVariant: "primary" | "secondary";
  inactiveIcon: ReactNode;
  inactiveLabel: string;
  activeLabel: string;
  activeTitle: string;
  activePressed?: boolean;
  onToggle: (
    next: boolean,
    current: T | null,
  ) => Promise<{ ok: true; record: T | null; indexed: boolean } | { ok: false; message: string }>;
};

function OptimisticToggleButton<T extends { uri: string }>({
  rendered,
  config,
}: {
  rendered: T | null;
  config: ToggleConfig<T>;
}) {
  const [written, setWritten] = useState<{ record: T | null; over: T | null } | null>(null);
  // Kept only while the page still shows what it showed when it was written.
  const current = written && written.over?.uri === rendered?.uri ? written.record : rendered;
  const [active, setActive] = useOptimistic(current !== null);
  const [pending, startTransition] = useTransition();

  const toggle = () => {
    if (pending) return;
    const next = !active;
    startTransition(async () => {
      setActive(next);
      const result = await config.onToggle(next, current);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      startTransition(() =>
        setWritten(result.indexed ? null : { record: result.record, over: rendered }),
      );
    });
  };

  return active ? (
    <Button
      variant="secondary"
      size="sm"
      pressed={config.activePressed}
      onClick={toggle}
      title={config.activeTitle}
    >
      <Check size={16} aria-hidden />
      {config.activeLabel}
    </Button>
  ) : (
    <Button variant={config.inactiveVariant} size="sm" onClick={toggle}>
      {config.inactiveIcon}
      {config.inactiveLabel}
    </Button>
  );
}

function StreamedToggleButton<T extends { uri: string }>({
  record,
  config,
}: {
  record: Promise<T | null>;
  config: ToggleConfig<T>;
}) {
  return <OptimisticToggleButton rendered={use(record)} config={config} />;
}

function StreamedToggleControl<T extends { uri: string }>({
  path,
  actor,
  record,
  config,
}: {
  path: string;
  actor: string | null | undefined;
  record: Streamed<T | null>;
  config: ToggleConfig<T>;
}) {
  const inert = (
    <Button variant={config.inactiveVariant} size="sm">
      {config.inactiveIcon}
      {config.inactiveLabel}
    </Button>
  );
  if (actor === undefined) return inert;
  if (actor && isPromise(record)) {
    return (
      <Suspense fallback={inert}>
        <StreamedToggleButton key={actor} record={record} config={config} />
      </Suspense>
    );
  }
  if (actor && !isPromise(record)) {
    return <OptimisticToggleButton key={actor} rendered={record} config={config} />;
  }
  return (
    <Button href={signInHref(path)} variant={config.inactiveVariant} size="sm">
      {config.inactiveIcon}
      {config.inactiveLabel}
    </Button>
  );
}

/**
 * Follow for whoever visits: as `actor`, the account they act as, with its
 * `follow` of `subject` if any; signed out (`actor` null), it leads to
 * signing in and back to `path`. Until the page knows who is viewing
 * (`actor` undefined) or whether they follow, the button shows, inert.
 */
export function FollowControl({
  subject,
  path,
  actor,
  follow,
}: {
  subject: string;
  path: string;
  actor: string | null | undefined;
  follow: Streamed<FollowRef | null>;
}) {
  return (
    <StreamedToggleControl
      path={path}
      actor={actor}
      record={follow}
      config={{
        inactiveVariant: "primary",
        inactiveIcon: <UserPlus size={16} aria-hidden />,
        inactiveLabel: "Follow",
        activeLabel: "Following",
        activeTitle: "Unfollow",
        onToggle: async (next, current) => {
          const repo = actor ?? "";
          const result = next
            ? await followActions.follow({ repo, subject }).catch(() => lost("follow"))
            : await followActions
                .unfollow({ repo, subject, uris: current ? [current.uri] : [] })
                .catch(() => lost("unfollow"));
          return result.ok ? { ok: true, record: result.follow, indexed: result.indexed } : result;
        },
      }}
    />
  );
}

/**
 * Endorse for whoever visits: as `actor`, the account they act as, with its
 * plain `endorsement` of `subject` if any; signed out (`actor` null), it leads
 * to signing in and back to `path`. Inert until both are known, like Follow.
 */
export function EndorseControl({
  subject,
  path,
  actor,
  endorsement,
}: {
  subject: string;
  path: string;
  actor: string | null | undefined;
  endorsement: Streamed<EndorsementRef | null>;
}) {
  return (
    <StreamedToggleControl
      path={path}
      actor={actor}
      record={endorsement}
      config={{
        inactiveVariant: "secondary",
        inactiveIcon: <ThumbsUp size={16} aria-hidden />,
        inactiveLabel: "Endorse",
        activeLabel: "Endorsed",
        activeTitle: "Revoke endorsement",
        activePressed: true,
        onToggle: async (next, current) => {
          const repo = actor ?? "";
          const result = next
            ? await endorsementActions.endorse({ repo, subject }).catch(() => lost("endorse"))
            : await endorsementActions
                .unendorse({ repo, subject, uris: current ? [current.uri] : [] })
                .catch(() => lost("unendorse"));
          return result.ok
            ? { ok: true, record: result.endorsement, indexed: result.indexed }
            : result;
        },
      }}
    />
  );
}

/**
 * A visitor's actions: Follow and Endorse (signed out, each leads to signing
 * in), Share and More. `actor` is the account the visitor acts as (undefined
 * while the page doesn't know yet: the buttons show, inert), `follow` and
 * `endorsement` its records for this account, if any, or on their way.
 */
export function VisitorActions({
  did,
  path,
  title,
  actor,
  follow,
  endorsement,
}: {
  did: string;
  path: string;
  title: string;
  actor: string | null | undefined;
  follow: Streamed<FollowRef | null>;
  endorsement: Streamed<EndorsementRef | null>;
}) {
  const router = useRouter();
  const [listOpen, setListOpen] = useState(false);
  // Bluesky opens a profile by its DID as well as by its handle.
  const blueskyUrl = `https://bsky.app/profile/${encodeURIComponent(did)}`;

  return (
    <>
      <FollowControl subject={did} path={path} actor={actor} follow={follow} />
      <EndorseControl subject={did} path={path} actor={actor} endorsement={endorsement} />
      <ShareButton path={path} title={title} />
      <Menu>
        <MenuTrigger asChild>
          {/* The full name for screen readers; on hover, a tooltip short enough
              not to run past the page's edge (it centers on the button). */}
          <MenuButton label={`More actions for ${title}`} tooltip="More actions" size="sm" />
        </MenuTrigger>
        <MenuContent label="More actions" align="end">
          <MenuItem
            onClick={() => {
              if (actor === null) router.push(signInHref(path));
              else if (actor) setListOpen(true);
            }}
          >
            <ListPlus size={16} aria-hidden />
            Add to list
          </MenuItem>
          <MenuItem onClick={() => void copyToClipboard(did, "Permanent ID")}>
            <Copy size={16} aria-hidden />
            Copy Permanent ID
          </MenuItem>
          <MenuItem onClick={() => window.open(blueskyUrl, "_blank", "noopener,noreferrer")}>
            <ExternalLink size={16} aria-hidden />
            Open on Bluesky
          </MenuItem>
        </MenuContent>
      </Menu>
      {actor && (
        <AddToListDialog
          open={listOpen}
          onClose={() => setListOpen(false)}
          repo={actor}
          kind="Accounts"
          target={did}
          targetLabel={title}
        />
      )}
    </>
  );
}

/**
 * The account's own actions, for whoever acts as it: Edit profile (when they
 * may edit it: `editHref`, else null) and Share.
 */
export function OwnerActions({
  editHref,
  path,
  title,
}: {
  editHref: string | null;
  path: string;
  title: string;
}) {
  return (
    <>
      {editHref && (
        <Button href={editHref} variant="secondary" size="sm">
          <Pencil size={16} aria-hidden />
          Edit profile
        </Button>
      )}
      <ShareButton path={path} title={title} />
    </>
  );
}

export type ProfileTab = {
  label: string;
  href: string;
  count?: string;
  /** Other paths this tab is current on (Following under Followers). */
  also?: string[];
  /** Also current on the pages below it (a list under Lists). */
  nested?: boolean;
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
  const pathname = decodeURIComponent(usePathname()).toLowerCase();
  const current = (tab: ProfileTab) =>
    [tab.href, ...(tab.also ?? [])].some((href) => href.toLowerCase() === pathname) ||
    Boolean(tab.nested && pathname.startsWith(`${tab.href.toLowerCase()}/`));
  const nav = useRef<HTMLElement>(null);
  // On a narrow screen the row scrolls sideways: keep the current tab in view
  // (opened from a link, a tab further along would be off-screen).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the page changes
  useEffect(() => {
    const row = nav.current;
    const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !tab || row.scrollWidth <= row.clientWidth) return;
    const start =
      tab.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
    const end = start + tab.offsetWidth;
    if (start < row.scrollLeft) row.scrollLeft = start;
    else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth;
  }, [pathname]);
  return (
    <nav
      ref={nav}
      aria-label={label}
      className={variant === "tabs" ? "profile-tabs" : "segmented-links"}
    >
      {/* A tab's page loads when the pointer or focus is on it, not with
          this one: eight tabs' worth of lists would compete with the page. */}
      {tabs.map((tab) => (
        <IntentLink
          key={tab.href}
          href={tab.href}
          className={variant === "tabs" ? "profile-tab" : "segmented-link"}
          aria-current={current(tab) ? "page" : undefined}
        >
          {tab.label}
          {tab.count !== undefined && <span className="profile-tab-count">{tab.count}</span>}
          <LinkPending />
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

export type RouteTabDef = {
  readonly label: string;
  readonly path: string;
  readonly also?: readonly string[];
  readonly nested?: boolean;
};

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
  const pathname = decodeURIComponent(usePathname());
  const base = `/${pathname.split("/").filter(Boolean).slice(0, baseSegments).join("/")}`;
  return (
    <ProfileTabs
      label={label}
      tabs={tabs.map((tab) => ({
        label: tab.label,
        href: `${base}${tab.path}`,
        also: tab.also?.map((sub) => `${base}${sub}`),
        nested: tab.nested,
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
