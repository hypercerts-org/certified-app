import "server-only";

import { type GroupAuditEntry, type GroupMember, type Membership, manages } from "@/lib/cgs";
import { getActorCards } from "@/lib/hypercerts/queries";
import type { ActorCard } from "@/lib/hypercerts/views";

/** An organization you belong to: the account (as the app shows any), and your role in it. */
export type Organization = {
  did: string;
  displayName: string;
  description: string | null;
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
};

export type AuditEntryView = GroupAuditEntry & {
  actorHandle: string | null;
  actorDisplayName: string;
};

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

const ROLE_SUMMARY: Record<string, string> = {
  owner: "You own this organization",
  admin: "You're an admin",
  member: "You're a member",
};

export const ROLE_ORDER: Record<string, number> = {
  owner: 0,
  admin: 1,
  member: 2,
};

export type ViewerOrgMembership = {
  role: string;
  roleLabel: string;
  /** Calm sentence describing the viewer's role on the organization's profile header. */
  summary: string;
  /** Admins and owners may manage members and edit the organization. */
  manages: boolean;
};

/**
 * The viewer's membership in `orgDid`, or null when signed out, expired, or
 * not a member — keeping private organization indicators hidden from non-members.
 */
export function viewerOrgMembership(
  memberships: readonly Membership[] | "expired" | null,
  orgDid: string,
): ViewerOrgMembership | null {
  if (!Array.isArray(memberships)) return null;
  const match = memberships.find((m) => m.groupDid === orgDid);
  if (!match) return null;
  return {
    role: match.role,
    roleLabel: ROLE_LABEL[match.role] ?? match.role,
    summary: ROLE_SUMMARY[match.role] ?? "You're a member",
    manages: manages(match),
  };
}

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
      description: card?.description ?? null,
      avatarUrl: card?.avatarUrl ?? null,
      isOrganization: true as const,
      handle: card?.handle ?? null,
      roleLabel: ROLE_LABEL[membership.role] ?? membership.role,
      manages: manages(membership),
    };
  });
}

/** Hydrates raw CGS group members with actor cards (accepts a pre-fetched map for batching). */
export async function hydrateGroupMembers(
  raw: GroupMember[],
  prefetchedCards?: ReadonlyMap<string, ActorCard>,
): Promise<GroupMemberRow[]> {
  const cards =
    prefetchedCards ?? new Map((await getActorCards(raw.map((m) => m.did))).map((c) => [c.did, c]));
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
