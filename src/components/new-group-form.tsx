"use client";

// Dedicated page form for creating a new shared organization account on CGS,
// followed by its one-time credentials handoff (handle, permanent ID, recovery password).

import {
  Banner,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  CopyableId,
  Field,
  Heading,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Text,
  Textarea,
} from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { switchActingAs } from "@/lib/acting-as-actions";
import * as groupActions from "@/lib/hypercerts/group-actions";
import { queryKeys } from "@/lib/query-keys";
import { isPdsHandleLabel, PDS_HANDLE_MAX, PDS_HANDLE_MIN } from "@/lib/validate";

export function NewGroupForm({
  pdsDomain = "certified.one",
  cancelHref,
}: {
  pdsDomain?: string;
  cancelHref: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [openingWorkspace, setOpeningWorkspace] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [created, setCreated] = useState<Extract<
    groupActions.CreateGroupResult,
    { ok: true }
  > | null>(null);

  const needsPasswordConfirm = Boolean(created?.accountPassword && !passwordSaved);
  const dirty =
    needsPasswordConfirm ||
    (!created &&
      (handle.trim() !== "" ||
        displayName.trim() !== "" ||
        description.trim() !== "" ||
        email.trim() !== ""));

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const cleanHandle = handle.trim().replace(/^@/, "").toLowerCase();

  const submit = async () => {
    if (submitting) return;
    if (!cleanHandle) {
      setError("Choose a handle for the organization.");
      return;
    }
    if (!isPdsHandleLabel(cleanHandle)) {
      setError(
        `Use ${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (cannot start or end with a hyphen).`,
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await groupActions
        .createGroup({
          handle: cleanHandle,
          displayName: displayName.trim() || undefined,
          description: description.trim() || undefined,
          email: email.trim() || undefined,
        })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm whether the organization was created. Reload to check.",
        }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setCreated(result);
      setPasswordSaved(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast(`Created @${result.handle}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (created) {
    const leaveDisabled = openingWorkspace || needsPasswordConfirm;
    return (
      <Card variant="panel" className="record-form-panel">
        <div className="stack">
          <div className="stack">
            <Heading level={2} size="heading">
              Organization created
            </Heading>
            <Text tone="muted">
              {created.accountPassword
                ? "Save the recovery password below before leaving — it is shown only once."
                : "Your organization is ready. You can open its workspace or invite teammates from organization settings."}
            </Text>
          </div>

          {created.accountPassword && (
            <Banner tone="warning">
              Store this recovery password in a password manager before leaving this page. It will
              not be shown again.
            </Banner>
          )}
          {created.profileNote && <Banner tone="warning">{created.profileNote}</Banner>}

          <dl className="facts">
            <div className="fact">
              <dt>Handle</dt>
              <dd>
                <CopyableId
                  value={created.handle}
                  displayValue={`@${created.handle}`}
                  label="Organization handle"
                  wrap
                />
              </dd>
            </div>
            <div className="fact">
              <dt>Permanent ID</dt>
              <dd>
                <CopyableId value={created.groupDid} label="Organization permanent ID" wrap />
              </dd>
            </div>
            {created.accountPassword && (
              <div className="fact">
                <dt>Recovery password</dt>
                <dd>
                  <CopyableId value={created.accountPassword} label="Recovery password" wrap />
                </dd>
              </div>
            )}
          </dl>

          {created.accountPassword && (
            <Checkbox
              checked={passwordSaved}
              onChange={(e) => setPasswordSaved(e.currentTarget.checked)}
              label="I've saved this recovery password"
            />
          )}

          <div className="form-action-bar">
            <Button
              variant="secondary"
              disabled={leaveDisabled}
              onClick={() => router.push(cancelHref)}
            >
              Back to organizations
            </Button>
            <Button
              variant="primary"
              disabled={needsPasswordConfirm}
              loading={openingWorkspace}
              onClick={async () => {
                const { groupDid, href } = created;
                setOpeningWorkspace(true);
                const switched = await switchActingAs(groupDid).catch(() => null);
                if (switched?.ok) {
                  void queryClient.resetQueries({ queryKey: queryKeys.likesAll });
                  void queryClient.resetQueries({ queryKey: queryKeys.repostsAll });
                  void queryClient.resetQueries({ queryKey: queryKeys.commentsAll });
                }
                setOpeningWorkspace(false);
                router.push(href);
              }}
            >
              Open workspace
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <>
      <form
        className="record-form record-form-narrow"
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
          description={`${PDS_HANDLE_MIN}–${PDS_HANDLE_MAX} lowercase letters, numbers, or hyphens (${cleanHandle.length}/${PDS_HANDLE_MAX}). You can connect your own domain like @yourorg.org later in settings.`}
        >
          {(field) => (
            <InputGroup>
              <InputGroupInput
                {...field}
                value={handle}
                onChange={(e) => setHandle(e.currentTarget.value)}
                placeholder="my-org"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={PDS_HANDLE_MAX}
                disabled={submitting}
                required
              />
              <InputGroupAddon>.{pdsDomain}</InputGroupAddon>
            </InputGroup>
          )}
        </Field>

        <Field label="Display name (optional)" description="Shown on the organization's profile.">
          {(field) => (
            <Input
              {...field}
              value={displayName}
              onChange={(e) => setDisplayName(e.currentTarget.value)}
              placeholder="My Organization"
              maxLength={640}
              disabled={submitting}
            />
          )}
        </Field>

        <Field label="Description (optional)" description="A short bio for the organization.">
          {(field) => (
            <Textarea
              {...field}
              value={description}
              onChange={(e) => setDescription(e.currentTarget.value)}
              rows={4}
              maxLength={2560}
              disabled={submitting}
            />
          )}
        </Field>

        <Field
          label="Recovery email (optional)"
          description="Recommended — used to reset the organization's account password if you ever lose access."
        >
          {(field) => (
            <Input
              {...field}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.currentTarget.value)}
              placeholder="team@example.org"
              maxLength={254}
              disabled={submitting}
            />
          )}
        </Field>

        <div className="form-action-bar">
          <Button
            variant="ghost"
            disabled={submitting}
            onClick={() => (dirty ? setConfirmLeave(true) : router.push(cancelHref))}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={submitting}>
            Create organization
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmLeave}
        title="Discard this organization draft?"
        description="The organization hasn't been created yet. What you entered will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => {
          setConfirmLeave(false);
          router.push(cancelHref);
        }}
      />
    </>
  );
}
