import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GroupMember, Membership } from "@/lib/cgs";
import type { ActorCard } from "@/lib/hypercerts/views";

vi.mock("server-only", () => ({}));

const mocks = {
  getActorCards: vi.fn<(dids: string[]) => Promise<ActorCard[]>>(),
};

vi.mock("@/lib/hypercerts/queries", () => ({
  getActorCards: (dids: string[]) => mocks.getActorCards(dids),
}));

const { hydrateGroupMembers, viewerOrgMembership } = await import("./organizations");

const ORG = "did:plc:org111111111111111111111";
const OTHER_ORG = "did:plc:org222222222222222222222";
const OWNER = "did:plc:own111111111111111111111";
const ADMIN = "did:plc:adm111111111111111111111";
const MEMBER = "did:plc:mem111111111111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getActorCards.mockResolvedValue([]);
});

describe("viewerOrgMembership", () => {
  it("returns null for signed-out, expired, or non-member viewers so private org state is never leaked", () => {
    const otherMemberships: Membership[] = [{ groupDid: OTHER_ORG, role: "owner" }];
    expect(viewerOrgMembership(null, ORG)).toBeNull();
    expect(viewerOrgMembership("expired", ORG)).toBeNull();
    expect(viewerOrgMembership([], ORG)).toBeNull();
    expect(viewerOrgMembership(otherMemberships, ORG)).toBeNull();
  });

  it("maps owner, admin, and member roles to their header summary and management access", () => {
    expect(viewerOrgMembership([{ groupDid: ORG, role: "owner" }], ORG)).toEqual({
      role: "owner",
      roleLabel: "Owner",
      summary: "You own this organization",
      manages: true,
    });
    expect(viewerOrgMembership([{ groupDid: ORG, role: "admin" }], ORG)).toEqual({
      role: "admin",
      roleLabel: "Admin",
      summary: "You're an admin",
      manages: true,
    });
    expect(viewerOrgMembership([{ groupDid: ORG, role: "member" }], ORG)).toEqual({
      role: "member",
      roleLabel: "Member",
      summary: "You're a member",
      manages: false,
    });
  });
});

describe("hydrateGroupMembers", () => {
  it("lists the owner first, then admins, then members, with hydrated actor cards and DID fallbacks", async () => {
    const raw: GroupMember[] = [
      { did: MEMBER, role: "member", addedAt: "2026-12-03T00:00:00Z" },
      { did: ADMIN, role: "admin", addedAt: "2026-12-02T00:00:00Z" },
      { did: OWNER, role: "owner", addedAt: "2026-12-01T00:00:00Z" },
    ];
    mocks.getActorCards.mockResolvedValueOnce([
      {
        did: OWNER,
        handle: "holke.certified.one",
        displayName: "Holke",
        description: null,
        avatarUrl: "https://cdn.example/holke.jpg",
        isOrganization: false,
      },
      {
        did: ADMIN,
        handle: "maya.certified.one",
        displayName: "Maya",
        description: null,
        avatarUrl: null,
        isOrganization: false,
      },
    ]);

    const rows = await hydrateGroupMembers(raw);
    expect(rows.map((r) => [r.actor.did, r.roleLabel, r.actor.displayName])).toEqual([
      [OWNER, "Owner", "Holke"],
      [ADMIN, "Admin", "Maya"],
      [MEMBER, "Member", MEMBER],
    ]);
  });

  it("uses prefetched actor cards without issuing an extra getActorCards call", async () => {
    const raw: GroupMember[] = [{ did: OWNER, role: "owner", addedAt: "2026-12-01T00:00:00Z" }];
    const prefetched = new Map<string, ActorCard>([
      [
        OWNER,
        {
          did: OWNER,
          handle: "holke.certified.one",
          displayName: "Holke",
          description: null,
          avatarUrl: null,
          isOrganization: false,
        },
      ],
    ]);

    const rows = await hydrateGroupMembers(raw, prefetched);
    expect(mocks.getActorCards).not.toHaveBeenCalled();
    expect(rows).toEqual([
      {
        actor: prefetched.get(OWNER),
        role: "owner",
        roleLabel: "Owner",
      },
    ]);
  });
});
