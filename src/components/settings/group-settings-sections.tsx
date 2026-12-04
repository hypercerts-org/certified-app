// Group settings → Account, below the account's own rows: the group's
// members and their roles, who it lists publicly as members, a transfer of
// its ownership (for the owner, or the member it is offered to), and its
// group status (the owner only). They were tabs of their own; on one page, a
// group's settings are read top to bottom.

import { Badge, IdentityRow, Text } from "@hypercerts-org/ui-react";
import { unstable_rethrow } from "next/navigation";
import { identityOf } from "@/components/actor";
import {
  AddMemberDialog,
  MemberActions,
  MemberVisibilityControl,
} from "@/components/group-dialogs";
import { GroupOwnershipSection, GroupStatusSection } from "@/components/settings/group-sections";
import {
  type GroupAccess,
  type GroupMemberRow,
  loadGroupIdentity,
  loadGroupMembers,
  loadMemberVisibility,
  loadOwnershipTransfer,
} from "@/components/settings/settings-access";
import { SettingsGroup, SettingsRow } from "@/components/settings/settings-frame";
import type { MemberVisibility } from "@/lib/cgs";
import { nameOf } from "@/lib/format";
import { getMemberAnswers, type MemberAnswer } from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";
import { actorHref } from "@/lib/routes";

type Access = Extract<GroupAccess, { status: "ok" }>;

const VISIBILITY_LABEL: Record<MemberVisibility, string> = {
  public: "Everyone",
  perMember: "Chosen members",
  private: "No one",
};

/** Who the group lists publicly as members: admins and the owner choose. */
export async function GroupPublicMembershipGroup({ access }: { access: Access }) {
  const visibility = await loadMemberVisibility(access.session, access.groupDid);
  return (
    <SettingsGroup
      title="Public membership"
      description="Whether people can show on their profiles that they belong to this group. The group publishes a membership record for each member it lists; it shows on the member's profile only once they accept it. Anyone can read the records the group publishes."
    >
      <SettingsRow
        label="Members listed publicly"
        description={
          access.isAdmin
            ? "Everyone, only the members admins choose, or no one."
            : "Only admins and the owner change this."
        }
      >
        {visibility === null ? (
          <Text size="body-sm" tone="muted">
            Can&apos;t be loaded right now.
          </Text>
        ) : access.isAdmin ? (
          <MemberVisibilityControl groupDid={access.groupDid} visibility={visibility} />
        ) : (
          <Text size="body-sm">{VISIBILITY_LABEL[visibility]}</Text>
        )}
      </SettingsRow>
    </SettingsGroup>
  );
}

/** How a member's public membership stands, as a short label; null when there's nothing to say. */
function publicStatus(
  member: GroupMemberRow,
  visibility: MemberVisibility | null,
  answers: Record<string, MemberAnswer> | null,
): string | null {
  if (visibility === null || visibility === "private") return null;
  if (!member.awardUri) return visibility === "perMember" ? "Not listed" : "Not yet published";
  const answer = answers?.[member.awardUri];
  if (answer === "accepted") return "On their profile";
  if (answer === "rejected") return "Declined";
  return answers ? "Awaiting acceptance" : null;
}

/** Who belongs to the group, with their roles; admins add and remove, the owner changes roles. */
export async function GroupMembersGroup({ access }: { access: Access }) {
  const [members, visibility, answers] = await Promise.all([
    loadGroupMembers(access.groupDid),
    loadMemberVisibility(access.session, access.groupDid),
    getMemberAnswers(access.groupDid).catch((err) => {
      unstable_rethrow(err);
      logError("[group-settings] member answers failed", err, { groupDid: access.groupDid });
      return null;
    }),
  ]);
  return (
    <SettingsGroup
      title={`Members (${members.length})`}
      description={
        access.isOwner
          ? "Add members, change roles, and remove admins and members."
          : access.isAdmin
            ? "Add and remove members. Only the owner changes roles."
            : "The owner and admins manage who belongs to this group."
      }
      action={
        access.isAdmin ? (
          <AddMemberDialog groupDid={access.groupDid} memberVisibility={visibility ?? undefined} />
        ) : undefined
      }
    >
      <ul className="divided settings-list">
        {members.map((member) => {
          const { actor, role, roleLabel } = member;
          const isSelf = actor.did === access.user.did;
          const canChangeRole = access.isOwner && role !== "owner";
          const canRemove =
            !isSelf &&
            role !== "owner" &&
            (access.isOwner || (access.isAdmin && role === "member"));
          // As CGS allows: admins for themselves and members, the owner for anyone.
          const canEdit = access.isOwner || (access.isAdmin && (isSelf || role === "member"));
          const status = publicStatus(member, visibility, answers);
          return (
            <li key={actor.did} className="settings-list-row">
              <IdentityRow
                {...identityOf(actor)}
                href={actorHref(actor)}
                secondary={
                  [actor.handle && `@${actor.handle}`, visibility !== "private" && member.note]
                    .filter(Boolean)
                    .join(" · ") || undefined
                }
              />
              <div className="settings-inline-actions">
                {status && <Badge variant="neutral">{status}</Badge>}
                {/* The role once, here at the end. */}
                <Badge variant="neutral">{roleLabel}</Badge>
                <MemberActions
                  groupDid={access.groupDid}
                  memberDid={actor.did}
                  memberName={nameOf(actor)}
                  role={role}
                  canChangeRole={canChangeRole}
                  canRemove={canRemove}
                  publicity={{
                    visibility: visibility ?? undefined,
                    public: member.public,
                    note: member.note,
                    awardUri: member.awardUri,
                    canEdit: canEdit && visibility !== null,
                  }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </SettingsGroup>
  );
}

/** Handing the group to another member: for its owner, or the member it is offered to. */
export async function GroupOwnershipGroup({ access }: { access: Access }) {
  const [{ name, handle }, members, transfer] = await Promise.all([
    loadGroupIdentity(access.groupDid),
    loadGroupMembers(access.groupDid),
    loadOwnershipTransfer(access.session, access.groupDid),
  ]);
  const isRecipient = Boolean(transfer?.pending && transfer.proposedOwner === access.user.did);
  if (!access.isOwner && !isRecipient) return null;
  return (
    <GroupOwnershipSection
      groupDid={access.groupDid}
      groupName={name}
      groupHandle={handle}
      callerDid={access.user.did}
      isOwner={access.isOwner}
      members={members}
      initialTransfer={transfer}
    />
  );
}

/** Whether the account stays a group: its owner's choice. */
export async function GroupStatusGroup({ access }: { access: Access }) {
  if (!access.isOwner) return null;
  const { name, handle } = await loadGroupIdentity(access.groupDid);
  return (
    <GroupStatusSection
      groupDid={access.groupDid}
      groupName={name}
      groupHandle={handle}
      isSelfOwned={access.isSelfOwned}
    />
  );
}
