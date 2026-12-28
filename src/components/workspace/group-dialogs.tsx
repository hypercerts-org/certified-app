"use client";

// Workspace group controls: managing an organization's members (add, remove,
// change role). Group creation lives on its own page (`new-group-form.tsx`).

import { Button, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import * as groupActions from "@/actions/group";
import { useActionForm } from "@/components/forms/use-action-form";
import { UserPlus } from "@/components/icons";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { required } from "@/lib/forms/form-rules";
import { queryKeys } from "@/lib/query-keys";

/** "Add member": invites an account into a group with member or admin role. */
export function AddMemberDialog({
  groupDid,
  triggerVariant = "ghost",
}: {
  groupDid: string;
  triggerVariant?: "primary" | "secondary" | "ghost";
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const defaultValues: { target: string; role: "member" | "admin" } = {
    target: "",
    role: "member",
  };
  const form = useActionForm({
    defaultValues,
    action: ({ target, role }) => groupActions.addMember(groupDid, { target: target.trim(), role }),
    onDone: () => {
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast("Member added");
    },
    lost: "We couldn't confirm whether the member was added. Reload to check.",
  });

  return (
    <>
      <Button variant={triggerVariant} size="sm" onClick={() => setOpen(true)}>
        <UserPlus size={16} aria-hidden />
        Add member
      </Button>
      <form.AppForm>
        <form.FormDialog
          open={open}
          onClose={() => setOpen(false)}
          title="Add member"
          description="Members can publish and endorse as this organization. Admins can also edit the profile and manage members."
          submitLabel="Add member"
        >
          <form.AppField
            name="target"
            validators={{
              onDynamic: required("Enter a username, profile link, or Permanent ID."),
            }}
          >
            {(field) => (
              <field.ActorField
                label="Account"
                description="Search by name or username, or paste a profile link or Permanent ID."
                required
              />
            )}
          </form.AppField>
          <form.AppField name="role">
            {(field) => (
              <field.ChoiceField
                label="Role"
                options={[
                  { value: "member", label: "Member" },
                  { value: "admin", label: "Admin" },
                ]}
              />
            )}
          </form.AppField>
        </form.FormDialog>
      </form.AppForm>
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
  groupDid: string;
  memberDid: string;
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
