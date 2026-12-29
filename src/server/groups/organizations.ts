// Organizations, members and audit log entries as the app shows them, with
// names, avatars and role labels.

import "server-only";

import type { Did } from "@/lib/records/identifiers";
import type { GroupAuditEntry } from "@/server/groups/cgs";
import { canManage, type GroupMember, type Membership } from "@/server/groups/cgs-members";
import { getActorCards } from "@/server/hypercerts/queries";
import type { ActorCard } from "@/server/hypercerts/views";

/** An organization you belong to: the account (as the app shows any), and your role in it. */
export type Organization = {
  did: Did;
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

export type ViewerMembership = {
  /** Calm sentence describing the viewer's role on the organization's profile header. */
  summary: string;
};

/**
 * The viewer's membership in `orgDid`, or null when signed out, expired, or
 * not a member — keeping private organization indicators hidden from non-members.
 */
export function getViewerMembership(
  memberships: readonly Membership[] | "expired" | null,
  organizationDid: Did,
): ViewerMembership | null {
  if (!Array.isArray(memberships)) return null;
  const match = memberships.find((m) => m.groupDid === organizationDid);
  if (!match) return null;
  return {
    summary: ROLE_SUMMARY[match.role] ?? "You're a member",
  };
}

/** The organizations of these memberships, as the app shows them. */
export async function getOrganizations(memberships: Membership[]): Promise<Organization[]> {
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
      manages: canManage(membership),
    };
  });
}

/** Group members with their actor cards; pass `prefetchedCards` when they are already at hand. */
export async function withActorCards(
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

/** Audit log entries with the handles and display names of who acted. */
export async function withActorNames(entries: GroupAuditEntry[]): Promise<AuditEntryView[]> {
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
