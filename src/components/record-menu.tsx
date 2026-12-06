"use client";

// A published record's header actions: Share, plus the three-dot menu with
// Add to list, Copy Permanent ID, Post update, and (for whoever may change
// the record: the account itself, or an organization's admins and owners)
// Edit and Delete.

import {
  Button,
  Menu,
  MenuButton,
  MenuContent,
  MenuItem,
  MenuTrigger,
  ResponsiveDialog,
} from "@hypercerts-org/ui-react";
import { Copy, ListPlus, MessageSquarePlus, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AddToListPopover } from "@/components/add-to-list-popover";
import { LikeButton } from "@/components/like-button";
import { copyToClipboard, ShareButton } from "@/components/profile-actions";
import { RepostButton } from "@/components/repost-button";
import { deleteActivity } from "@/lib/hypercerts/activity-actions";
import { deleteProject } from "@/lib/hypercerts/project-actions";
import type { ListKind } from "@/lib/lists";
import { newUpdateHref } from "@/lib/routes";
import { signInHref } from "@/lib/validate";

export function RecordMenu({
  uri,
  path,
  what,
  listKind,
  title,
  actor,
  likeCount = 0,
  likeUri = null,
  showRepost = true,
  repostCount = 0,
  repostUri = null,
  editHref,
  postUpdateRepo = null,
  consequence,
}: {
  /** Record AT-URI, for Like, Copy Permanent ID and Add to list. */
  uri: string;
  /** Canonical path on this site, for Share and sign-in returnTo. */
  path: string;
  /** What the record is, in lower case: "project", "activity". */
  what: string;
  /** Typed list kind this record fits into (`Projects` or `Activities`). */
  listKind: ListKind["label"];
  /** The record's own title, for screen readers and confirmations. */
  title: string;
  /** The signed-in acting account DID, null when signed out, or undefined while loading. */
  actor: string | null | undefined;
  /** Indexed number of likes on this record. */
  likeCount?: number;
  /** Acting account's like record AT-URI if already liked, else null. */
  likeUri?: string | null;
  /** Whether to show the Repost action button. */
  showRepost?: boolean;
  /** Indexed number of reposts on this record. */
  repostCount?: number;
  /** Acting account's repost record AT-URI if already reposted, else null. */
  repostUri?: string | null;
  /** Its edit form when the viewer may edit it, else null. */
  editHref: string | null;
  /** Repository DID when the viewer may post updates on this record, else null. */
  postUpdateRepo?: string | null;
  /** What deleting it does beyond itself ("Its activities stay."), for the confirmation. */
  consequence?: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const shareWhat = `${what.charAt(0).toUpperCase()}${what.slice(1)} link`;

  const handleDelete = async () => {
    if (deleting) return;
    const [, , did, , rkey] = uri.split("/");
    if (!did || !rkey) return;
    setDeleting(true);
    try {
      const action = what === "project" ? deleteProject : deleteActivity;
      const res = await action(did, rkey).catch(() => ({
        ok: false as const,
        message: `We couldn't confirm whether the ${what} was deleted. Reload to check.`,
      }));
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setConfirming(false);
      const label = `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
      toast(res.indexed ? `${label} deleted` : `${label} deleted — it may take a moment to clear`);
      router.push(res.href);
      router.refresh();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
      <div className="record-utility-group" role="group" aria-label={`Actions for ${title}`}>
        {showRepost && (
          <RepostButton
            subject={uri}
            path={path}
            actor={actor}
            initialCount={repostCount}
            initialRepostUri={repostUri}
            variant="header"
          />
        )}
        <LikeButton
          subject={uri}
          path={path}
          actor={actor}
          initialCount={likeCount}
          initialLikeUri={likeUri}
          variant="header"
        />
        <ShareButton path={path} title={title} what={shareWhat} iconOnly />
        <AddToListPopover
          open={Boolean(actor && listOpen)}
          onClose={() => setListOpen(false)}
          repo={actor ?? ""}
          kind={listKind}
          target={uri}
          targetLabel={title}
        >
          <Menu>
            <MenuTrigger asChild>
              {/* The full name for screen readers; on hover, a short tooltip. */}
              {/* Beside small buttons (Follow, Like, Share), so small too. */}
              <MenuButton label={`More actions for ${title}`} tooltip="More actions" size="sm" />
            </MenuTrigger>
            <MenuContent label={`Actions for this ${what}`} align="end">
              <MenuItem
                onClick={() => {
                  if (actor === null) {
                    router.push(signInHref(path));
                    return;
                  }
                  if (actor) setListOpen(true);
                }}
              >
                <ListPlus size={16} aria-hidden />
                Add to list
              </MenuItem>
              <MenuItem onClick={() => void copyToClipboard(uri, "Permanent ID")}>
                <Copy size={16} aria-hidden />
                Copy Permanent ID
              </MenuItem>
              {postUpdateRepo && (
                <MenuItem onClick={() => router.push(newUpdateHref(postUpdateRepo, uri))}>
                  <MessageSquarePlus size={16} aria-hidden />
                  Post update
                </MenuItem>
              )}
              {editHref && (
                <>
                  <MenuItem onClick={() => router.push(editHref)}>
                    <Pencil size={16} aria-hidden />
                    Edit {what}
                  </MenuItem>
                  <MenuItem destructive onClick={() => setConfirming(true)}>
                    <Trash2 size={16} aria-hidden />
                    Delete {what}
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
        </AddToListPopover>
      </div>
      {editHref && (
        <ResponsiveDialog
          open={confirming}
          onClose={() => {
            if (!deleting) setConfirming(false);
          }}
          title={`Delete this ${what}?`}
          description={
            <>
              “{title}” will be permanently removed from this account and from the pages that show
              it. This can&apos;t be undone.{consequence ? ` ${consequence}` : ""}
            </>
          }
          size="sm"
          footer={
            <>
              <Button variant="secondary" disabled={deleting} onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button variant="destructive" loading={deleting} onClick={() => void handleDelete()}>
                Delete {what}
              </Button>
            </>
          }
        />
      )}
    </>
  );
}
