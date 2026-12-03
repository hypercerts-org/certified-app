"use client";

// Workspace group controls: managing an organization's members (add, remove,
// change role). Group creation lives on its own page (`new-group-form.tsx`).

import { Button, Field, SegmentedControl, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog, FormDialog } from "@/components/action-dialogs";
import { ActorPicker } from "@/components/actor-picker";
import * as groupActions from "@/lib/hypercerts/group-actions";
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
  const [target, setTarget] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setTarget("");
    setRole("member");
    setError(null);
  };

  const submit = async () => {
    if (submitting) return;
    if (!target.trim()) {
      setError("Enter a handle, DID, or Certified profile link.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await groupActions
        .addMember(groupDid, { target: target.trim(), role })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the member was added. Reload to check.",
        }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setOpen(false);
      reset();
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast("Member added");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button
        variant={triggerVariant}
        size="sm"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        <UserPlus size={16} aria-hidden />
        Add member
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Add member"
        description="Members can publish and endorse as this group. Admins can also edit the profile and manage members."
        submitLabel="Add member"
        submitting={submitting}
        error={error}
        onSubmit={() => void submit()}
      >
        <Field
          label="Account"
          description="Search by name or handle, or paste a DID or Certified link."
        >
          {(field) => (
            <ActorPicker
              {...field}
              value={target}
              onChange={setTarget}
              placeholder="@alice.bsky.social"
              required
            />
          )}
        </Field>
        <SegmentedControl
          label="Role"
          options={[
            { value: "member", label: "Member" },
            { value: "admin", label: "Admin" },
          ]}
          value={role}
          onChange={(next) => setRole(next as "member" | "admin")}
        />
      </FormDialog>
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
          {memberName} will no longer be able to act or publish on behalf of this group. Records
          they already published stay.
        </Text>
      </ConfirmDialog>
    </span>
  );
}
