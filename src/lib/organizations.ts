import "server-only";

import { type GroupAuditEntry, type GroupMember, type Membership, manages } from "@/lib/cgs";
import { getActorCards } from "@/lib/hypercerts/queries";
import type { ActorCard } from "@/lib/hypercerts/views";

/** An organization you belong to: the account (as the app shows any), and your role in it. */
export type Organization = {
  did: string;
  displayName: string;
  avatarUrl: string | null;
  isOrganization: true;
  /** Its handle, verified both ways, or null. */
  handle: string | null;
  /** "Member", "Admin" or "Owner". */
  roleLabel: string;
  /** Admins and owners may edit its profile in this app. */
  manages: boolean;
};

export type GroupMemberRow = {
  actor: ActorCard;
  role: string;
  roleLabel: string;
  /** Their publish choice, used when the group lets admins choose per member. */
  public: boolean;
  /** Their public role title. */
  note: string | null;
  /** The membership award the group publishes for them, if any. */
  awardUri: string | null;
};

export type AuditEntryView = GroupAuditEntry & {
  actorHandle: string | null;
  actorDisplayName: string;
};

export const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

export const ROLE_ORDER: Record<string, number> = {
  owner: 0,
  admin: 1,
  member: 2,
};

/** The organizations of these memberships, as the app shows them. */
export async function toOrganizations(memberships: Membership[]): Promise<Organization[]> {
  // Names, avatars and handles for all of them at once (getActorCards).
  const cards = new Map(
    (await getActorCards(memberships.map((m) => m.groupDid))).map((card) => [card.did, card]),
  );
  return memberships.map((membership) => {
    const card = cards.get(membership.groupDid);
    return {
      did: membership.groupDid,
      displayName: card?.displayName ?? membership.groupDid,
      avatarUrl: card?.avatarUrl ?? null,
      isOrganization: true as const,
      handle: card?.handle ?? null,
      roleLabel: ROLE_LABEL[membership.role] ?? membership.role,
      manages: manages(membership),
    };
  });
}

/** Hydrates raw CGS group members with actor cards, sorted Owner → Admin → Member. */
export async function hydrateGroupMembers(raw: GroupMember[]): Promise<GroupMemberRow[]> {
  const cards = new Map((await getActorCards(raw.map((m) => m.did))).map((c) => [c.did, c]));
  return raw
    .map((member) => ({
      actor: cards.get(member.did) ?? {
        did: member.did,
        handle: null,
        displayName: member.did,
        description: null,
        avatarUrl: null,
        isOrganization: false,
      },
      role: member.role,
      roleLabel: ROLE_LABEL[member.role] ?? member.role,
      public: member.public,
      note: member.note ?? null,
      awardUri: member.awardUri ?? null,
    }))
    .sort((a, b) => (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9));
}

/** Hydrates raw CGS audit log entries with actor handles and display names. */
export async function hydrateAuditEntries(entries: GroupAuditEntry[]): Promise<AuditEntryView[]> {
  const uniqueActors = [...new Set(entries.map((entry) => entry.actorDid))];
  const cards = new Map((await getActorCards(uniqueActors)).map((c) => [c.did, c]));
  return entries.map((entry) => {
    const card = cards.get(entry.actorDid);
    return {
      ...entry,
      actorHandle: card?.handle ?? null,
      actorDisplayName: card?.displayName ?? entry.actorDid,
    };
  });
}
