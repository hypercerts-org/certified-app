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
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Link2,
  ListPlus,
  Pencil,
  Share,
  ThumbsUp,
  UserPlus,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Suspense, use, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { AddToListPopover } from "@/components/add-to-list-popover";
import { getPreviousHref } from "@/components/scroll-to-top";
import { useWorkspaceTabCounts } from "@/components/workspace-tab-counts";
import * as endorsementActions from "@/lib/hypercerts/endorsement-actions";
import * as followActions from "@/lib/hypercerts/follow-actions";
import type { EndorsementRef, FollowRef } from "@/lib/hypercerts/views";
import { returnPath, signInHref } from "@/lib/validate";

/** Copies `text`, and says so (or that it failed) in a toast. */
export async function copyToClipboard(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
  } catch {
    toast.error(`${what} couldn't be copied`);
  }
}

/** One-click inline copy button beside an account's username in the profile header. */
export function CopyHandleButton({ handle }: { handle: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(handle);
      setCopied(true);
      toast("Username copied");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Username couldn't be copied");
    }
  };

  return (
    <button
      type="button"
      className="profile-handle-copy-btn"
      aria-label={copied ? `Copied @${handle}` : `Copy @${handle}`}
      title={copied ? "Copied" : "Copy username"}
      onClick={() => void copy()}
    >
      {copied ? <Check size={13} strokeWidth={2.25} aria-hidden /> : <Copy size={13} aria-hidden />}
    </button>
  );
}

/** True on touch devices that support the native OS share sheet (not desktop macOS). */
function useNativeMobileShare() {
  const [native, setNative] = useState(false);
  useEffect(() => {
    setNative(
      typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        window.matchMedia("(pointer: coarse)").matches,
    );
  }, []);
  return native;
}

function shareUrlOf(path: string, what: string) {
  // If ProfileAddress updated a DID URL to its handle via history.replaceState,
  // share the canonical handle address rather than the original DID path.
  const currentActor =
    what === "Profile link" ? window.location.pathname.split("/").filter(Boolean)[0] : undefined;
  const target = currentActor ? `/${currentActor}` : path;
  return new URL(target, window.location.origin).href;
}

function shareToBluesky(title: string, url: string) {
  const text = `${title}\n${url}`;
  window.open(
    `https://bsky.app/intent/compose?text=${encodeURIComponent(text)}`,
    "_blank",
    "noopener,noreferrer",
  );
}

function shareToX(title: string, url: string) {
  window.open(
    `https://x.com/intent/post?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`,
    "_blank",
    "noopener,noreferrer",
  );
}

/**
 * Shares a page's address: on desktop opens a compact Share menu (Copy link,
 * Bluesky, X); on mobile touch uses the native OS share sheet.
 */
export function ShareButton({
  path,
  title,
  what = "Profile link",
  iconOnly = false,
}: {
  path: string;
  title: string;
  what?: string;
  iconOnly?: boolean;
}) {
  const nativeShare = useNativeMobileShare();
  const trigger = iconOnly ? (
    <Button
      variant="secondary"
      size="sm"
      aria-label={`Share ${title}`}
      data-tooltip="Share"
      className="header-icon-action"
    >
      <Share size={16} aria-hidden />
    </Button>
  ) : (
    <Button variant="secondary" size="sm">
      <Share size={16} aria-hidden />
      Share
    </Button>
  );

  if (nativeShare) {
    const invoke = async () => {
      const url = shareUrlOf(path, what);
      try {
        await navigator.share({ title, url });
      } catch {
        // Closing the share sheet rejects too: nothing to report.
      }
    };
    return iconOnly ? (
      <Button
        variant="secondary"
        size="sm"
        onClick={invoke}
        aria-label={`Share ${title}`}
        tooltip="Share"
        className="header-icon-action"
      >
        <Share size={16} aria-hidden />
      </Button>
    ) : (
      <Button variant="secondary" size="sm" onClick={invoke}>
        <Share size={16} aria-hidden />
        Share
      </Button>
    );
  }

  return (
    <Menu>
      <MenuTrigger asChild>{trigger}</MenuTrigger>
      <MenuContent label={`Share ${title}`} align="end">
        <MenuItem onClick={() => void copyToClipboard(shareUrlOf(path, what), what)}>
          <Link2 size={15} aria-hidden />
          Copy link
        </MenuItem>
        <MenuItem onClick={() => shareToBluesky(title, shareUrlOf(path, what))}>
          <ExternalLink size={15} aria-hidden />
          Share on Bluesky
        </MenuItem>
        <MenuItem onClick={() => shareToX(title, shareUrlOf(path, what))}>
          <ExternalLink size={15} aria-hidden />
          Share on X
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** Compact icon-only share button for the right end of a post's `.post-actions` row. */
export function PostShareButton({
  path,
  title,
  what = "Link",
}: {
  path: string;
  title: string;
  what?: string;
}) {
  const nativeShare = useNativeMobileShare();
  const urlOf = () => new URL(path, window.location.origin).href;

  if (nativeShare) {
    return (
      <button
        type="button"
        className="post-like-button post-share-button"
        aria-label={`Share ${title}`}
        data-tooltip="Share"
        onClick={async () => {
          try {
            await navigator.share({ title, url: urlOf() });
          } catch {
            // Closing the share sheet rejects too: nothing to report.
          }
        }}
      >
        <Share size={15} strokeWidth={1.75} aria-hidden />
      </button>
    );
  }

  return (
    <Menu className="post-share-menu">
      <MenuTrigger asChild>
        <button
          type="button"
          className="post-like-button post-share-button"
          aria-label={`Share ${title}`}
          data-tooltip="Share"
        >
          <Share size={15} strokeWidth={1.75} aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent label={`Share ${title}`} align="end">
        <MenuItem onClick={() => void copyToClipboard(urlOf(), what)}>
          <Link2 size={15} aria-hidden />
          Copy link
        </MenuItem>
        <MenuItem onClick={() => shareToBluesky(title, urlOf())}>
          <ExternalLink size={15} aria-hidden />
          Share on Bluesky
        </MenuItem>
        <MenuItem onClick={() => shareToX(title, urlOf())}>
          <ExternalLink size={15} aria-hidden />
          Share on X
        </MenuItem>
      </MenuContent>
    </Menu>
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
  const router = useRouter();
  const tabCounts = useWorkspaceTabCounts();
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
          const token = tabCounts.push("Following", { main: next ? 1 : -1 });
          const result = next
            ? await followActions.follow({ repo, subject }).catch(() => lost("follow"))
            : await followActions
                .unfollow({ repo, subject, uris: current ? [current.uri] : [] })
                .catch(() => lost("unfollow"));
          if (!result.ok) {
            tabCounts.cancel(token);
            return result;
          }
          tabCounts.settle(token);
          router.refresh();
          return { ok: true, record: result.follow, indexed: result.indexed };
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
      <AddToListPopover
        open={Boolean(actor && listOpen)}
        onClose={() => setListOpen(false)}
        repo={actor ?? ""}
        kind="Accounts"
        target={did}
        targetLabel={title}
      >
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
      </AddToListPopover>
    </>
  );
}

/**
 * Returns to the page the user came from before opening their public profile,
 * even if they switched profile tabs while here. Falls back to `fallbackHref`
 * when opened directly (new tab or refresh).
 */
export function ProfileBackButton({ fallbackHref }: { fallbackHref: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const returnTo = useRef<string | null>(null);
  const initialSubPath = useRef<string | null>(null);
  const switchedTabs = useRef(false);

  useEffect(() => {
    const subPath = pathname.split("/").slice(2).join("/");
    if (initialSubPath.current === null) {
      initialSubPath.current = subPath;
      let origin = getPreviousHref(pathname);
      if (!origin && document.referrer) {
        try {
          const ref = new URL(document.referrer);
          if (ref.origin === window.location.origin && ref.pathname !== pathname) {
            const candidate = `${ref.pathname}${ref.search}`;
            if (returnPath(candidate) === candidate) origin = candidate;
          }
        } catch {
          // Ignore malformed referrer URLs.
        }
      }
      returnTo.current = origin;
    } else if (subPath !== initialSubPath.current) {
      switchedTabs.current = true;
    }
  }, [pathname]);

  const goBack = () => {
    if (returnTo.current) {
      if (!switchedTabs.current) {
        router.back();
        return;
      }
      router.push(returnTo.current);
      return;
    }
    router.push(fallbackHref);
  };

  return (
    <Button variant="secondary" size="sm" onClick={goBack}>
      <ArrowLeft size={15} aria-hidden />
      Back
    </Button>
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
