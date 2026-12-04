"use client";

// Workspace group controls: creating a new group on CGS (with one-time
// recovery password handoff) and managing an organization's members (add,
// remove, change role) and how they appear publicly (who the group lists as
// members, each member's role title).

import {
  Banner,
  Button,
  Checkbox,
  CopyableId,
  Field,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  ResponsiveDialog,
  SegmentedControl,
  Text,
  Textarea,
} from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog, FormDialog } from "@/components/action-dialogs";
import { ActorPicker } from "@/components/actor-picker";
import { switchActingAs } from "@/lib/acting-as-actions";
import { ROW_ACTION } from "@/lib/button-roles";
import type { MemberVisibility } from "@/lib/cgs";
import * as groupActions from "@/lib/hypercerts/group-actions";
import { queryKeys } from "@/lib/query-keys";

/** "New group": registers a group on CGS and initializes its organization record. */
export function NewGroupDialog({
  pdsDomain = "certified.one",
  open: controlledOpen,
  onOpenChange,
}: {
  pdsDomain?: string;
  /** Controlled open state when triggered from a menu (hides the built-in trigger button). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const formId = useId();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const controlled = controlledOpen !== undefined;
  const open = controlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlled) onOpenChange?.(next);
    else setUncontrolledOpen(next);
  };
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [openingWorkspace, setOpeningWorkspace] = useState(false);
  const [created, setCreated] = useState<Extract<
    groupActions.CreateGroupResult,
    { ok: true }
  > | null>(null);

  const reset = () => {
    setHandle("");
    setDisplayName("");
    setDescription("");
    setEmail("");
    setError(null);
    setCreated(null);
  };

  const close = () => {
    if (submitting || openingWorkspace) return;
    setOpen(false);
    reset();
  };

  const submit = async () => {
    if (submitting) return;
    if (!handle.trim()) {
      setError("Choose a handle for the group.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await groupActions
        .createGroup({
          handle: handle.trim(),
          displayName: displayName.trim() || undefined,
          description: description.trim() || undefined,
          email: email.trim() || undefined,
        })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the group was created. Reload to check.",
        }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setCreated(result);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast(`Created @${result.handle}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {!controlled && (
        <Button
          {...ROW_ACTION}
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
        >
          <Plus size={16} aria-hidden />
          New group
        </Button>
      )}
      <ResponsiveDialog
        open={open}
        onClose={close}
        title={created ? "Group created" : "New group"}
        description={
          created
            ? created.accountPassword
              ? "Save the recovery password below before closing — it is shown only once."
              : "Your group is ready. You can open its workspace or invite members from group settings."
            : "Create a shared group account on Certified. You start as its owner and can invite teammates."
        }
        footer={
          created ? (
            <>
              <Button variant="secondary" disabled={openingWorkspace} onClick={close}>
                Done
              </Button>
              <Button
                variant="primary"
                loading={openingWorkspace}
                onClick={async () => {
                  const { groupDid, href } = created;
                  setOpeningWorkspace(true);
                  // Opening the workspace doesn't depend on the switch: a
                  // switch that fails or never answers still opens it.
                  const switched = await switchActingAs(groupDid).catch(() => null);
                  if (switched?.ok) {
                    void queryClient.resetQueries({ queryKey: queryKeys.likesAll });
                    void queryClient.resetQueries({ queryKey: queryKeys.commentsAll });
                  }
                  setOpeningWorkspace(false);
                  setOpen(false);
                  reset();
                  router.push(href);
                }}
              >
                Open workspace
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" disabled={submitting} onClick={close}>
                Cancel
              </Button>
              <Button type="submit" form={formId} variant="primary" loading={submitting}>
                Create group
              </Button>
            </>
          )
        }
      >
        {created ? (
          <div className="stack">
            {created.profileNote && <Banner tone="warning">{created.profileNote}</Banner>}
            <dl className="facts">
              <div className="fact">
                <dt>Handle</dt>
                <dd>
                  <CopyableId
                    value={created.handle}
                    displayValue={`@${created.handle}`}
                    label="Group handle"
                    wrap
                  />
                </dd>
              </div>
              <div className="fact">
                <dt>Permanent ID</dt>
                <dd>
                  <CopyableId value={created.groupDid} label="Group permanent ID" wrap />
                </dd>
              </div>
              {created.accountPassword && (
                <div className="fact">
                  <dt>Account password</dt>
                  <dd>
                    <CopyableId value={created.accountPassword} label="Account password" wrap />
                  </dd>
                </div>
              )}
            </dl>
          </div>
        ) : (
          <form
            id={formId}
            className="stack"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {error && (
              <Banner tone="danger" role="alert">
                {error}
              </Banner>
            )}
            <Field
              label="Handle"
              description="Letters, numbers, and hyphens. You can connect a custom domain later in group settings."
            >
              {(field) => (
                <InputGroup>
                  <InputGroupInput
                    {...field}
                    value={handle}
                    onChange={(e) => setHandle(e.currentTarget.value)}
                    placeholder="my-group"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={63}
                    required
                  />
                  <InputGroupAddon>.{pdsDomain}</InputGroupAddon>
                </InputGroup>
              )}
            </Field>
            <Field label="Display name" description="Optional. Shown on the group's profile.">
              {(field) => (
                <Input
                  {...field}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.currentTarget.value)}
                  placeholder="My Group"
                  maxLength={640}
                />
              )}
            </Field>
            <Field label="Description" description="Optional. A short bio for the group.">
              {(field) => (
                <Textarea
                  {...field}
                  value={description}
                  onChange={(e) => setDescription(e.currentTarget.value)}
                  rows={3}
                  maxLength={2560}
                />
              )}
            </Field>
            <Field
              label="Recovery email"
              description="Optional. Used by the PDS for account recovery."
            >
              {(field) => (
                <Input
                  {...field}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.currentTarget.value)}
                  placeholder="team@example.org"
                  maxLength={254}
                />
              )}
            </Field>
          </form>
        )}
      </ResponsiveDialog>
    </>
  );
}

/** Longest role title CGS keeps. */
const MAX_ROLE_TITLE = 500;

/** How the add dialog explains what the group publishes about a new member. */
const ADD_PUBLIC_NOTE: Record<MemberVisibility, string> = {
  public:
    "This group lists all its members publicly. The membership shows on their profile once they accept it.",
  perMember:
    "If you list them publicly, the membership shows on their profile once they accept it.",
  private: "This group doesn't list its members publicly.",
};

/** "Add member": invites an account into a group with member or admin role. */
export function AddMemberDialog({
  groupDid,
  memberVisibility,
}: {
  groupDid: string;
  /** Who the group lists publicly; unknown where the page didn't load it. */
  memberVisibility?: MemberVisibility;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [roleTitle, setRoleTitle] = useState("");
  const [listed, setListed] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setTarget("");
    setRole("member");
    setRoleTitle("");
    setListed(true);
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
        .addMember(groupDid, {
          target: target.trim(),
          role,
          ...(roleTitle.trim() && { note: roleTitle.trim() }),
          ...(memberVisibility === "perMember" && { public: listed }),
        })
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
        variant="ghost"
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
        {memberVisibility !== "private" && (
          <>
            <RoleTitleField value={roleTitle} onChange={setRoleTitle} />
            {memberVisibility === "perMember" && (
              <Checkbox
                label="List them publicly as a member"
                checked={listed}
                onChange={(event) => setListed(event.target.checked)}
              />
            )}
          </>
        )}
        {memberVisibility && (
          <Text size="body-sm" tone="muted">
            {ADD_PUBLIC_NOTE[memberVisibility]}
          </Text>
        )}
      </FormDialog>
    </>
  );
}

/** A member's public role title, as the group states it on their membership. */
function RoleTitleField({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return (
    <Field
      label="Role title (optional)"
      description="Shown with the membership, such as “Programme lead”."
    >
      {(field) => (
        <Input
          {...field}
          value={value}
          maxLength={MAX_ROLE_TITLE}
          placeholder="Programme lead"
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

/** What can be changed about how a member appears publicly, and by whom. */
export type MemberPublicity = {
  /** Who the group lists publicly; unknown where the page didn't load it. */
  visibility?: MemberVisibility;
  /** Their own choice, used when the group lets admins choose per member. */
  public: boolean;
  note: string | null;
  /** The membership award the group publishes for them, if any. */
  awardUri: string | null;
  /** Whether the viewer may change it: an admin for themselves and members, the owner for anyone. */
  canEdit: boolean;
};

/** "Edit": a member's role title and, when admins choose per member, whether the group lists them. */
function EditPublicityDialog({
  groupDid,
  memberDid,
  memberName,
  publicity,
  open,
  onClose,
}: {
  groupDid: string;
  memberDid: string;
  memberName: string;
  publicity: MemberPublicity;
  open: boolean;
  onClose: () => void;
}) {
  const [roleTitle, setRoleTitle] = useState(publicity.note ?? "");
  const [listed, setListed] = useState(publicity.public);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const perMember = publicity.visibility === "perMember";
  const titleChanged = roleTitle.trim() !== (publicity.note ?? "");

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await groupActions
        .updateMemberPublicity(groupDid, {
          memberDid,
          note: roleTitle.trim(),
          ...(perMember && { public: listed }),
        })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the change was saved. Reload to check.",
        }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      onClose();
      toast(`Updated ${memberName}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`${memberName} in public`}
      description="How this group lists them as a member. Their profile shows the membership only once they accept it."
      submitLabel="Save"
      submitting={submitting}
      error={error}
      onSubmit={() => void submit()}
    >
      {perMember && (
        <Checkbox
          label="List them publicly as a member"
          checked={listed}
          onChange={(event) => setListed(event.target.checked)}
        />
      )}
      <RoleTitleField value={roleTitle} onChange={setRoleTitle} />
      {titleChanged && publicity.awardUri && (
        <Text size="body-sm" tone="muted">
          A new role title asks {memberName} to accept the membership again. Until they do, it
          doesn&apos;t show on their profile.
        </Text>
      )}
    </FormDialog>
  );
}

const VISIBILITY_OPTIONS: { value: MemberVisibility; label: string }[] = [
  { value: "public", label: "Everyone" },
  { value: "perMember", label: "Chosen members" },
  { value: "private", label: "No one" },
];

/** What changing who the group lists does, said before it happens. */
const VISIBILITY_CHANGE: Record<MemberVisibility, string> = {
  public:
    "The group will list every member publicly. Each membership shows on the member's profile once they accept it.",
  perMember:
    "The group will list only the members you choose. Members you don't list are taken off the public record.",
  private:
    "The group will list no one. Every public membership record it published is deleted, and the memberships disappear from members' profiles.",
};

/** Who the group lists publicly as members (admin or owner), confirmed before it changes. */
export function MemberVisibilityControl({
  groupDid,
  visibility,
}: {
  groupDid: string;
  visibility: MemberVisibility;
}) {
  const [choice, setChoice] = useState<MemberVisibility | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const confirm = () => {
    if (!choice || pending) return;
    startTransition(async () => {
      const result = await groupActions.changeMemberVisibility(groupDid, choice).catch(() => ({
        ok: false as const,
        message: "We couldn't confirm whether the change was saved. Reload to check.",
      }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setChoice(null);
      toast("Public membership updated");
    });
  };

  return (
    <>
      <SegmentedControl
        label="Who the group lists publicly"
        options={VISIBILITY_OPTIONS}
        value={visibility}
        onChange={(next) => {
          if (next === visibility) return;
          setError(null);
          setChoice(next as MemberVisibility);
        }}
      />
      <ConfirmDialog
        open={choice !== null}
        onClose={() => setChoice(null)}
        title={
          choice
            ? `List ${VISIBILITY_OPTIONS.find((o) => o.value === choice)?.label.toLowerCase()}?`
            : ""
        }
        confirmLabel="Change"
        confirmVariant={choice === "private" ? "destructive" : "primary"}
        loading={pending}
        error={error}
        onConfirm={confirm}
      >
        {choice && <Text>{VISIBILITY_CHANGE[choice]}</Text>}
      </ConfirmDialog>
    </>
  );
}

/**
 * Role switch (owner), Remove (admin/owner) and, where the page knows how the
 * member appears publicly, Edit for their role title and listing.
 */
export function MemberActions({
  groupDid,
  memberDid,
  memberName,
  role,
  canChangeRole,
  canRemove,
  publicity,
}: {
  groupDid: string;
  memberDid: string;
  memberName: string;
  role: string;
  canChangeRole: boolean;
  canRemove: boolean;
  publicity?: MemberPublicity;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [eraseHistory, setEraseHistory] = useState(false);
  const [pending, startTransition] = useTransition();

  const canEdit = Boolean(publicity?.canEdit && publicity.visibility !== "private");
  if (!canChangeRole && !canRemove && !canEdit) return null;
  // Past or present: a group that lists members may have published one.
  const mayHaveRecord = Boolean(
    publicity?.awardUri || (publicity?.visibility && publicity.visibility !== "private"),
  );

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
      const result = await groupActions
        .removeMember(groupDid, memberDid, { eraseHistory })
        .catch(() => ({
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
      {canEdit && publicity && (
        <>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setEditing(true)}>
            Edit
          </Button>
          {editing && (
            <EditPublicityDialog
              groupDid={groupDid}
              memberDid={memberDid}
              memberName={memberName}
              publicity={publicity}
              open={editing}
              onClose={() => setEditing(false)}
            />
          )}
        </>
      )}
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
        onClose={() => {
          setConfirming(false);
          setEraseHistory(false);
        }}
        title={`Remove ${memberName}?`}
        confirmLabel="Remove"
        loading={pending}
        onConfirm={confirmRemove}
      >
        <Text>
          {memberName} will no longer be able to act or publish on behalf of this group. Records
          they already published stay.
        </Text>
        {mayHaveRecord && (
          <>
            <Text>
              Their public membership ends: the group&apos;s record shows they were a member until
              today.
            </Text>
            <Checkbox
              label="Erase the record that they were a member"
              description="Deletes every public membership record this group published for them. Copies others already made may remain."
              checked={eraseHistory}
              onChange={(event) => setEraseHistory(event.target.checked)}
            />
          </>
        )}
      </ConfirmDialog>
    </span>
  );
}
