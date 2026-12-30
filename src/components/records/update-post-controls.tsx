"use client";

// Controls for creating an update on a project/activity, and for editing or
// deleting an existing update post in a timeline. Authoring lives on dedicated
// pages (`new-update` / `edit-update`); deleting stays a confirmation dialog.

import {
  Button,
  Menu,
  MenuButton,
  MenuContent,
  MenuItem,
  MenuTrigger,
  ResponsiveDialog,
} from "@hypercerts-org/ui-react";
import { Pencil, Plus, Trash } from "@hypercerts-org/ui-react/icons";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import * as updateActions from "@/actions/update";
import { getEditUpdateHref, getNewUpdateHref } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";

/** Button that links to the dedicated "Post an update" page for a project or activity. */
export function PostUpdateButton({
  repo,
  subjectUri,
  variant = "secondary",
}: {
  repo: Did;
  subjectUri: AtUri;
  variant?: "primary" | "secondary";
}) {
  return (
    <Button variant={variant} size="sm" href={getNewUpdateHref(repo, subjectUri)}>
      <Plus size={15} aria-hidden />
      Post update
    </Button>
  );
}

/** Three-dot owner menu on an update post (Edit / Delete). */
export function UpdateOwnerMenu({
  repo,
  rkey,
  subjectUri,
  title,
}: {
  repo: Did;
  rkey: string;
  subjectUri: AtUri;
  title: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      const result = await updateActions.deleteUpdate({ repo, rkey, subjectUri }).catch(() => ({
        ok: false as const,
        reason: "unknown" as const,
        message: "We couldn't confirm whether the update was deleted. Reload to check.",
      }));
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setConfirming(false);
      toast(result.indexed ? "Update deleted" : "Update deleted — it may take a moment to clear");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <MenuButton label={`More actions for update ${title}`} tooltip="More actions" size="sm" />
        </MenuTrigger>
        <MenuContent label="Update actions" align="end">
          <MenuItem onClick={() => router.push(getEditUpdateHref(repo, rkey, subjectUri))}>
            <Pencil size={16} aria-hidden />
            Edit update
          </MenuItem>
          <MenuItem destructive onClick={() => setConfirming(true)}>
            <Trash size={16} aria-hidden />
            Delete update
          </MenuItem>
        </MenuContent>
      </Menu>

      <ResponsiveDialog
        open={confirming}
        onClose={() => {
          if (!deleting) setConfirming(false);
        }}
        title="Delete this update?"
        description={
          <>
            “{title}” will be removed from its account&apos;s repository, and from the timelines
            that show it. This can&apos;t be undone.
          </>
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={deleting} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={deleting} onClick={() => void handleDelete()}>
              Delete update
            </Button>
          </>
        }
      />
    </>
  );
}
