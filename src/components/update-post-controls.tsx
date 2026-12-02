"use client";

// Controls for creating an update on a project/activity, and for editing or
// deleting an existing update post in a timeline.

import {
  Button,
  Menu,
  MenuButton,
  MenuContent,
  MenuItem,
  MenuTrigger,
  ResponsiveDialog,
} from "@hypercerts-org/ui-react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import * as updateActions from "@/lib/hypercerts/update-actions";

const UpdateDialog = dynamic(
  () => import("@/components/update-dialog").then((m) => m.UpdateDialog),
  { ssr: false },
);

/** Button that opens the "Post an update" dialog for a project or activity. */
export function PostUpdateButton({
  repo,
  subjectUri,
  subjectTitle,
  variant = "secondary",
}: {
  repo: string;
  subjectUri: string;
  subjectTitle: string;
  variant?: "primary" | "secondary";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size="sm" onClick={() => setOpen(true)}>
        <Plus size={15} aria-hidden />
        Post update
      </Button>
      {open && (
        <UpdateDialog
          mode="create"
          open={open}
          onClose={() => setOpen(false)}
          repo={repo}
          subjectUri={subjectUri}
          subjectTitle={subjectTitle}
        />
      )}
    </>
  );
}

/** Three-dot owner menu on an update post (Edit / Delete). */
export function UpdateOwnerMenu({
  repo,
  rkey,
  subjectUri,
  title,
}: {
  repo: string;
  rkey: string;
  subjectUri: string;
  title: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      const res = await updateActions.deleteUpdate({ repo, rkey, subjectUri }).catch(() => ({
        ok: false as const,
        reason: "unknown" as const,
        message: "We couldn't confirm whether the update was deleted. Reload to check.",
      }));
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setConfirming(false);
      toast(res.indexed ? "Update deleted" : "Update deleted — it may take a moment to clear");
      router.refresh();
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
          <MenuItem onClick={() => setEditing(true)}>
            <Pencil size={16} aria-hidden />
            Edit update
          </MenuItem>
          <MenuItem destructive onClick={() => setConfirming(true)}>
            <Trash2 size={16} aria-hidden />
            Delete update
          </MenuItem>
        </MenuContent>
      </Menu>

      {editing && (
        <UpdateDialog
          mode="edit"
          open={editing}
          onClose={() => setEditing(false)}
          repo={repo}
          rkey={rkey}
          subjectUri={subjectUri}
        />
      )}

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
