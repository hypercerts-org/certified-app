// Group settings → Account, below the account's own rows: the group's
// members and their roles, whether it publishes them ("Public membership"), a
// transfer of its ownership (for the owner, or the member it is offered to),
// and its group status (the owner only). They were tabs of their own; on one
// page, a group's settings are read top to bottom.

import { Badge, IdentityRow } from "@hypercerts-org/ui-react";
import { unstable_rethrow } from "next/navigation";
import { identityOf } from "@/components/actor";
import { AddMemberDialog, MemberActions } from "@/components/group-dialogs";
import { GroupOwnershipSection, GroupStatusSection } from "@/components/settings/group-sections";
import { MembershipVisibilityRow } from "@/components/settings/membership-visibility-row";
import {
  type GroupAccess,
  loadGroupIdentity,
  loadGroupMembers,
  loadOwnershipTransfer,
} from "@/components/settings/settings-access";
import { SettingsGroup } from "@/components/settings/settings-frame";
import { getGroupSettings } from "@/lib/cgs";
import { nameOf } from "@/lib/format";
import { logError } from "@/lib/log";
import { isMembershipVisibility, type MembershipVisibility } from "@/lib/membership-visibility";
import { actorHref } from "@/lib/routes";

type Access = Extract<GroupAccess, { status: "ok" }>;

/** Who belongs to the group, with their roles; admins add and remove, the owner changes roles. */
export async function GroupMembersGroup({ access }: { access: Access }) {
  const members = await loadGroupMembers(access.groupDid);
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
      action={access.isAdmin ? <AddMemberDialog groupDid={access.groupDid} /> : undefined}
    >
      <ul className="divided settings-list">
        {members.map(({ actor, role, roleLabel }) => {
          const isSelf = actor.did === access.user.did;
          const canChangeRole = access.isOwner && role !== "owner";
          const canRemove =
            !isSelf &&
            role !== "owner" &&
            (access.isOwner || (access.isAdmin && role === "member"));
          return (
            <li key={actor.did} className="settings-list-row">
              <IdentityRow
                {...identityOf(actor)}
                href={actorHref(actor)}
                secondary={actor.handle ? `@${actor.handle}` : undefined}
              />
              <div className="settings-inline-actions">
                {/* The role once, here at the end. */}
                <Badge variant="neutral">{roleLabel}</Badge>
                <MemberActions
                  groupDid={access.groupDid}
                  memberDid={actor.did}
                  memberName={nameOf(actor)}
                  role={role}
                  canChangeRole={canChangeRole}
                  canRemove={canRemove}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </SettingsGroup>
  );
}

/**
 * Whether the group publishes a public record of each membership: admins and
 * the owner choose, every member sees the choice (CGS, read live).
 */
export async function GroupPublicMembershipGroup({ access }: { access: Access }) {
  let visibility: MembershipVisibility | null = null;
  try {
    const { membershipVisibility } = await getGroupSettings(access.session, access.groupDid);
    if (isMembershipVisibility(membershipVisibility)) visibility = membershipVisibility;
    else {
      logError("[group-settings] unknown membership visibility", null, {
        groupDid: access.groupDid,
        membershipVisibility,
      });
    }
  } catch (err) {
    unstable_rethrow(err);
    logError("[group-settings] settings failed", err, { groupDid: access.groupDid });
  }
  return (
    <SettingsGroup
      title="Public membership"
      description="The group can publish a record of each membership in its own account. Records are public under both options that publish them: anyone can read them. A membership shows on someone's profile only after they accept it, and they can hide it again."
    >
      <MembershipVisibilityRow
        groupDid={access.groupDid}
        initial={visibility}
        canChange={access.isAdmin}
      />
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
