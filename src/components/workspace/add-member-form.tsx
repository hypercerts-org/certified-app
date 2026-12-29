"use client";

// The form behind AddMemberDialog (group-dialogs): an account and its role.

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as groupActions from "@/actions/group";
import { useActionForm } from "@/components/forms/use-action-form";
import { createRequiredRule } from "@/lib/forms/form-rules";
import { queryKeys } from "@/lib/query-keys";
import type { Did } from "@/lib/records/identifiers";

export function AddMemberForm({
  groupDid,
  open,
  onClose,
}: {
  groupDid: Did;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const defaultValues: { target: string; role: "member" | "admin" } = {
    target: "",
    role: "member",
  };
  const form = useActionForm({
    defaultValues,
    action: ({ target, role }) => groupActions.addMember(groupDid, { target: target.trim(), role }),
    onDone: () => {
      onClose();
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast("Member added");
    },
    lost: "We couldn't confirm whether the member was added. Reload to check.",
  });

  return (
    <form.AppForm>
      <form.FormDialog
        open={open}
        onClose={onClose}
        title="Add member"
        description="Members can publish and endorse as this organization. Admins can also edit the profile and manage members."
        submitLabel="Add member"
      >
        <form.AppField
          name="target"
          validators={{
            onDynamic: createRequiredRule("Enter a username, profile link, or Permanent ID."),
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
  );
}
