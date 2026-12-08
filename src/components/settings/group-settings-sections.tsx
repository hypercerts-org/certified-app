// Group settings → Account, below the account's own rows: a transfer of its
// ownership (for the owner, or the member it is offered to), and its group
// status (the owner only). Group member management lives on /[actor]/workspace/members.

import { GroupOwnershipSection, GroupStatusSection } from "@/components/settings/group-sections";
import {
  type GroupAccess,
  loadGroupIdentity,
  loadGroupMembers,
  loadOwnershipTransfer,
} from "@/components/settings/settings-access";

type Access = Extract<GroupAccess, { status: "ok" }>;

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
