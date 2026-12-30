"use client";

// Workspace group controls: managing an organization's members (add, remove,
// change role). Group creation lives on its own page (`new-group-form.tsx`).

import { Button, Text } from "@hypercerts-org/ui-react";
import { UserPlus } from "@hypercerts-org/ui-react/icons";
import { useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import * as groupActions from "@/actions/group";
import { useFormDialog } from "@/components/forms/use-form-dialog";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { queryKeys } from "@/lib/query-keys";
import type { Did } from "@/lib/records/identifiers";

const AddMemberForm = dynamic(() => import("./add-member-form").then((m) => m.AddMemberForm), {
  ssr: false,
});

/** "Add member": invites an account into a group with member or admin role. */
export function AddMemberDialog({
  groupDid,
  triggerVariant = "ghost",
}: {
  groupDid: Did;
  triggerVariant?: "primary" | "secondary" | "ghost";
}) {
  const { opened, show, dialog } = useFormDialog();
  return (
    <>
      <Button variant={triggerVariant} size="sm" onClick={show}>
        <UserPlus size={16} aria-hidden />
        Add member
      </Button>
      {opened && <AddMemberForm groupDid={groupDid} {...dialog} />}
    </>
  );
}

/** Role switch (owner) and Remove (admin/owner) controls for a non-owner group member. */
export function MemberActions({
  groupDid,
  memberDid,
  memberName,
  role,
  canChangeRole,
  canRemove,
}: {
  groupDid: Did;
  memberDid: Did;
  memberName: string;
  role: string;
  canChangeRole: boolean;
  canRemove: boolean;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!canChangeRole && !canRemove) return null;

  const nextRole: "member" | "admin" = role === "admin" ? "member" : "admin";

  const toggleRole = () => {
    if (pending) return;
    startTransition(async () => {
      const result = await groupActions
        .changeMemberRole(groupDid, { memberDid, role: nextRole })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm the role change. Reload to check.",
        }));
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast(`${memberName} is now ${nextRole === "admin" ? "an admin" : "a member"}`);
    });
  };

  const confirmRemove = () => {
    if (pending) return;
    startTransition(async () => {
      const result = await groupActions.removeMember(groupDid, memberDid).catch(() => ({
        ok: false as const,
        message: "We couldn't confirm removing the member. Reload to check.",
      }));
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setConfirming(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast(`Removed ${memberName}`);
    });
  };

  return (
    <span className="endorsement-row-end">
      {canChangeRole && (
        <Button variant="ghost" size="sm" disabled={pending} onClick={toggleRole}>
          {nextRole === "admin" ? "Make admin" : "Make member"}
        </Button>
      )}
      {canRemove && (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirming(true)}>
          Remove
        </Button>
      )}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`Remove ${memberName}?`}
        confirmLabel="Remove"
        loading={pending}
        onConfirm={confirmRemove}
      >
        <Text>
          {memberName} will no longer be able to act or publish on behalf of this organization. Work
          they already published stays.
        </Text>
      </ConfirmDialog>
    </span>
  );
}
