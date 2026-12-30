"use client";

// Organization settings: ownership transfer and status, and the members'
// activity log.

import { Badge, Banner, Button, Field, IdentityRow, Select, Text } from "@hypercerts-org/ui-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  type AuditEntryView,
  acceptGroupOwnershipTransfer,
  cancelGroupOwnershipTransfer,
  deleteGroupAccount,
  getGroupAuditLog,
  proposeGroupOwnershipTransfer,
} from "@/actions/group";
import { toIdentityProps } from "@/components/accounts/actor";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { IntentLink } from "@/components/ui/intent-link";
import { getActorName } from "@/lib/format";
import { getActorHref } from "@/lib/navigation/routes";
import { queryKeys } from "@/lib/query-keys";
import type { Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";
import type { OwnershipTransferStatus } from "@/server/groups/cgs";
import type { GroupMemberRow } from "./settings-access";
import { SettingsGroup, SettingsRow } from "./settings-frame";

const shortDateFmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
const dateTimeFmt = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function formatShortDate(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : shortDateFmt.format(date);
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : `${dateTimeFmt.format(date)} UTC`;
}

// ---------------------------------------------------------------------------
// Ownership Transfer (`/[actor]/settings/ownership`)
// ---------------------------------------------------------------------------

export function GroupOwnershipSection({
  groupDid,
  groupName,
  groupHandle,
  callerDid,
  isOwner,
  members,
  initialTransfer,
}: {
  groupDid: Did;
  groupName: string;
  groupHandle: string | null;
  callerDid: Did;
  isOwner: boolean;
  members: GroupMemberRow[];
  initialTransfer: OwnershipTransferStatus | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [transfer, setTransfer] = useState<OwnershipTransferStatus | null>(initialTransfer);
  const [targetDid, setTargetDid] = useState<Did | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"propose" | "accept" | null>(null);

  const isRecipient =
    !isOwner && Boolean(transfer?.pending && transfer.proposedOwner === callerDid);
  const eligibleTargets = members.filter((m) => m.role !== "owner" && m.actor.did !== callerDid);
  const memberByDid = (did: Did) => members.find((m) => m.actor.did === did);
  const targetMember = targetDid ? memberByDid(targetDid) : undefined;
  const proposedMember = transfer?.proposedOwner ? memberByDid(transfer.proposedOwner) : undefined;

  /** Runs `action` on the transfer, closes its dialog, then says what went wrong or calls `onDone`. */
  const run = async <T extends { ok: true }>(
    action: () => Promise<T | { ok: false; message: string }>,
    lost: string,
    onDone: (result: T) => void,
  ) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await action().catch(() => ({ ok: false as const, message: lost }));
    setBusy(false);
    setConfirming(null);
    if (result.ok) onDone(result);
    else setError(result.message);
  };

  const propose = (targetDid: Did) =>
    run(
      () => proposeGroupOwnershipTransfer(groupDid, targetDid),
      "Couldn't confirm whether the transfer was proposed. Reload to check.",
      (result) => {
        setTransfer(result.transfer);
        setTargetDid(null);
        toast("Ownership transfer proposed");
        router.refresh();
      },
    );

  const accept = () =>
    run(
      () => acceptGroupOwnershipTransfer(groupDid),
      "Couldn't confirm whether ownership transferred. Reload to check.",
      () => {
        setTransfer({ groupDid, pending: false });
        void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
        toast(`You are now the owner of ${groupName}`);
      },
    );

  const cancel = () =>
    run(
      () => cancelGroupOwnershipTransfer(groupDid),
      "Couldn't confirm whether the transfer was cancelled. Reload to check.",
      () => {
        setTransfer({ groupDid, pending: false });
        toast(isRecipient ? "Ownership transfer declined" : "Transfer cancelled");
        router.refresh();
      },
    );

  const pending = transfer?.pending && transfer.proposedOwner;

  return (
    <>
      <SettingsGroup title="Transfer ownership">
        {pending ? (
          <SettingsRow
            label="Pending transfer"
            description={
              isRecipient
                ? "Accepting makes you the owner, and the current owner becomes an admin."
                : "Nothing changes until the proposed owner accepts."
            }
            actions={
              isRecipient ? (
                <>
                  <Button variant="link" size="lg" disabled={busy} onClick={() => void cancel()}>
                    Decline
                  </Button>
                  <Button
                    variant="link"
                    size="lg"
                    disabled={busy}
                    onClick={() => setConfirming("accept")}
                  >
                    Accept
                  </Button>
                </>
              ) : (
                <Button variant="link" size="lg" disabled={busy} onClick={() => void cancel()}>
                  Cancel transfer
                </Button>
              )
            }
          >
            {error && (
              <Banner tone="danger" role="alert">
                {error}
              </Banner>
            )}
            {proposedMember ? (
              <IdentityRow
                {...toIdentityProps(proposedMember.actor)}
                href={getActorHref(proposedMember.actor)}
                secondary="Proposed owner"
              />
            ) : (
              <Text size="body-sm" tone="ink">
                {transfer.proposedOwner}
              </Text>
            )}
            <Text size="body-sm" tone="muted">
              Proposed {formatShortDate(transfer.createdAt)} — expires{" "}
              {formatShortDate(transfer.expiresAt)} if not accepted.
            </Text>
          </SettingsRow>
        ) : (
          <SettingsRow
            label="New owner"
            description="Pick an existing member. Nothing changes until they accept."
          >
            {error && (
              <Banner tone="danger" role="alert">
                {error}
              </Banner>
            )}
            {eligibleTargets.length === 0 ? (
              <Text size="body-sm" tone="muted">
                This organization has no other members yet. Add someone under Members above first.
              </Text>
            ) : (
              <div className="flex w-full max-w-lg flex-col gap-4">
                <Field label="Member">
                  {(field) => (
                    <Select
                      {...field}
                      value={targetDid ?? ""}
                      onChange={({ currentTarget: { value } }) =>
                        setTargetDid(isDid(value) ? value : null)
                      }
                      disabled={busy}
                    >
                      <option value="">Select a member…</option>
                      {eligibleTargets.map((m) => (
                        <option key={m.actor.did} value={m.actor.did}>
                          {m.actor.handle ? `@${m.actor.handle}` : getActorName(m.actor)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!targetDid || busy}
                    loading={busy}
                    onClick={() => setConfirming("propose")}
                  >
                    Propose transfer
                  </Button>
                </div>
              </div>
            )}
            <Text size="body-sm" tone="muted">
              Moves control of this organization within Certified; doesn&apos;t change its sign-in
              email or password.
            </Text>
          </SettingsRow>
        )}
      </SettingsGroup>

      <ConfirmDialog
        open={confirming === "propose"}
        onClose={() => setConfirming(null)}
        title="Propose new owner"
        confirmLabel="Propose transfer"
        confirmVariant="primary"
        loading={busy}
        onConfirm={() => targetDid && void propose(targetDid)}
      >
        <Text>
          Propose{" "}
          <strong>
            {targetMember?.actor.handle
              ? `@${targetMember.actor.handle}`
              : targetMember
                ? getActorName(targetMember.actor)
                : targetDid}
          </strong>{" "}
          as the owner of <strong>{groupHandle ? `@${groupHandle}` : groupName}</strong>? They
          become the owner once they accept — and you become an admin. You can cancel until then.
        </Text>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirming === "accept"}
        onClose={() => setConfirming(null)}
        title="Accept ownership"
        confirmLabel="Accept ownership"
        confirmVariant="primary"
        loading={busy}
        onConfirm={() => void accept()}
      >
        <Text>
          Become the owner of <strong>{groupHandle ? `@${groupHandle}` : groupName}</strong>? The
          current owner becomes an admin. Only the new owner can undo this, by transferring
          ownership back.
        </Text>
      </ConfirmDialog>
    </>
  );
}

// ---------------------------------------------------------------------------
// Activity Log (`/[actor]/workspace/members/activity`)
// ---------------------------------------------------------------------------

export function GroupAuditLogSection({
  groupDid,
  initialEntries,
  initialCursor,
  hideHeading = false,
}: {
  groupDid: Did;
  initialEntries: AuditEntryView[];
  initialCursor?: string;
  hideHeading?: boolean;
}) {
  const [entries, setEntries] = useState(initialEntries);
  const [cursor, setCursor] = useState(initialCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMore = async () => {
    if (!cursor || loading) return;
    setLoading(true);
    setError(null);
    try {
      const result = await getGroupAuditLog(groupDid, cursor);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setEntries((prev) => [...prev, ...result.entries]);
      setCursor(result.cursor);
    } catch {
      setError("Couldn't load more activity right now. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SettingsGroup
      title={hideHeading ? undefined : "Audit log"}
      description={hideHeading ? undefined : "Recorded actions taken on this group's behalf."}
    >
      {entries.length === 0 ? (
        <Text size="body-sm" tone="muted">
          No activity recorded yet.
        </Text>
      ) : (
        <div className="stack">
          <ul className="divide-y divide-line">
            {entries.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="font-hc-mono text-hc-body-sm text-ink">{entry.action}</code>
                  <Badge
                    variant={
                      entry.result === "permitted"
                        ? "success"
                        : entry.result === "denied"
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {entry.result}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Text as="span" size="body-sm" tone="muted">
                    by{" "}
                    <IntentLink
                      href={getActorHref(entry.actorHandle ?? entry.actorDid)}
                      className="inline-link"
                    >
                      {entry.actorHandle ? `@${entry.actorHandle}` : entry.actorDisplayName}
                    </IntentLink>
                  </Text>
                  <Text as="span" size="body-sm" tone="muted">
                    <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
                  </Text>
                </div>
                {(entry.collection || entry.rkey) && (
                  <code className="wrap-anywhere font-hc-mono text-hc-body-sm text-muted">
                    {[entry.collection, entry.rkey].filter(Boolean).join(" / ")}
                  </code>
                )}
              </li>
            ))}
          </ul>
          {error && (
            <Banner tone="danger" role="alert">
              {error}
            </Banner>
          )}
          {cursor && (
            <Button variant="secondary" size="sm" loading={loading} onClick={() => void loadMore()}>
              Load more
            </Button>
          )}
        </div>
      )}
    </SettingsGroup>
  );
}

// ---------------------------------------------------------------------------
// Group Status (`/[actor]/settings/status`)
// ---------------------------------------------------------------------------

export function GroupStatusSection({
  groupDid,
  groupName,
  groupHandle,
  isSelfOwned,
}: {
  groupDid: Did;
  groupName: string;
  groupHandle: string | null;
  isSelfOwned: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [destroying, setDestroying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDestroy = async () => {
    if (destroying) return;
    setDestroying(true);
    setError(null);
    try {
      const result = await deleteGroupAccount(groupDid);
      if (!result.ok) {
        setError(result.message);
        setConfirmOpen(false);
        return;
      }
      setConfirmOpen(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrganizations });
      toast(`${groupHandle ? `@${groupHandle}` : groupName} is now a personal account`);
      router.push(isSelfOwned ? "/settings" : "/workspace");
    } catch {
      setConfirmOpen(false);
      setError("Couldn't confirm whether the organization was updated. Reload to check.");
    } finally {
      setDestroying(false);
    }
  };

  return (
    <>
      <SettingsGroup title="Organization status">
        <SettingsRow
          label="Turn back into a personal account"
          description="Teammates can no longer act for it and shared organization features go away. Nothing is deleted, and you can turn it back into an organization later."
          actions={
            <Button
              variant="link"
              size="lg"
              disabled={destroying}
              onClick={() => setConfirmOpen(true)}
            >
              Turn back
            </Button>
          }
        >
          <Text size="body-sm" tone="muted">
            Active organization on Certified
          </Text>
          {error && (
            <Banner tone="danger" role="alert">
              {error}
            </Banner>
          )}
        </SettingsRow>
      </SettingsGroup>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={`Turn ${groupHandle ? `@${groupHandle}` : groupName} back into a personal account?`}
        confirmLabel="Turn back"
        confirmVariant="primary"
        loading={destroying}
        onConfirm={() => void handleDestroy()}
      >
        <Text>
          Teammates can no longer act for it and shared organization features go away. The account,
          its username, and everything it published stay, and you can turn it back into an
          organization later.
        </Text>
      </ConfirmDialog>
    </>
  );
}
