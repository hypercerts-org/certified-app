import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GroupMember, Membership } from "@/lib/cgs";
import type { ActorCard } from "@/lib/hypercerts/views";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ unstable_rethrow: () => {} }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

class MockSessionUnavailableError extends Error {}

const mocks = {
  getActingAs: vi.fn<() => Promise<string | null>>(),
  getMemberships: vi.fn<() => Promise<Membership[] | "expired" | null>>(),
  getGroupMembers: vi.fn<() => Promise<GroupMember[] | "expired" | null>>(),
  getActorCards: vi.fn<(dids: string[]) => Promise<ActorCard[]>>(),
  logError: vi.fn(),
};

vi.mock("@/lib/acting-as", () => ({ getActingAs: () => mocks.getActingAs() }));
vi.mock("@/lib/auth/dal", () => ({ SessionUnavailableError: MockSessionUnavailableError }));
vi.mock("@/lib/memberships", () => ({
  getMemberships: () => mocks.getMemberships(),
  getGroupMembers: (...args: unknown[]) => mocks.getGroupMembers(...(args as [])),
}));
vi.mock("@/lib/hypercerts/queries", () => ({
  getActorCards: (dids: string[]) => mocks.getActorCards(dids),
}));
vi.mock("@/lib/log", () => ({ logError: (...args: unknown[]) => mocks.logError(...args) }));

const { OrgRoleIndicator, OrgTeamCard } = await import("./profile-org-membership");

const USER = "did:plc:user11111111111111111111";
const ADMIN = "did:plc:admn11111111111111111111";
const MEMBER = "did:plc:memb11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const OTHER_ORG = "did:plc:org222222222222222222222";

const ORG_IDENTITY = {
  did: ORG,
  handle: "acme.certified.one",
  displayName: "Acme Org",
  avatarUrl: null,
  isOrganization: true,
};

function collectText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ").replace(/\s+/g, " ");
  if (isValidElement<{ children?: ReactNode; name?: string }>(node)) {
    const own = typeof node.props.name === "string" ? node.props.name : "";
    return [own, collectText(node.props.children)].filter(Boolean).join(" ").replace(/\s+/g, " ");
  }
  return "";
}

function collectHrefs(node: ReactNode): string[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(collectHrefs);
  if (isValidElement<{ children?: ReactNode; href?: string }>(node)) {
    const href = typeof node.props.href === "string" ? [node.props.href] : [];
    return [...href, ...collectHrefs(node.props.children)];
  }
  return [];
}

function collectSwitchLinks(node: ReactNode): Array<{
  did: string;
  href: string;
  actingAs: boolean;
  previousDid: string | null;
  text: string;
}> {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(collectSwitchLinks);
  if (
    isValidElement<{
      children?: ReactNode;
      organization?: { did: string };
      previousDid?: string | null;
      href?: string;
      actingAs?: boolean;
    }>(node)
  ) {
    const own =
      typeof node.props.organization?.did === "string" &&
      typeof node.props.href === "string" &&
      typeof node.props.actingAs === "boolean"
        ? [
            {
              did: node.props.organization.did,
              href: node.props.href,
              actingAs: node.props.actingAs,
              previousDid: node.props.previousDid ?? null,
              text: collectText(node.props.children),
            },
          ]
        : [];
    return [...own, ...collectSwitchLinks(node.props.children)];
  }
  return [];
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getActingAs.mockResolvedValue(USER);
  mocks.getMemberships.mockResolvedValue([{ groupDid: ORG, role: "owner" }]);
  mocks.getGroupMembers.mockResolvedValue([
    { did: MEMBER, role: "member", addedAt: "2026-12-03T00:00:00Z" },
    { did: ADMIN, role: "admin", addedAt: "2026-12-02T00:00:00Z" },
    { did: USER, role: "owner", addedAt: "2026-12-01T00:00:00Z" },
  ]);
  mocks.getActorCards.mockResolvedValue([
    {
      did: USER,
      handle: "holke.certified.one",
      displayName: "Holke",
      description: null,
      avatarUrl: null,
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
    {
      did: MEMBER,
      handle: "sam.certified.one",
      displayName: "Sam",
      description: null,
      avatarUrl: null,
      isOrganization: false,
    },
  ]);
});

describe("OrgRoleIndicator", () => {
  it("renders nothing for signed-out visitors and non-members", async () => {
    mocks.getMemberships.mockResolvedValueOnce(null);
    expect(await OrgRoleIndicator({ organization: ORG_IDENTITY })).toBeNull();

    mocks.getMemberships.mockResolvedValueOnce([{ groupDid: OTHER_ORG, role: "owner" }]);
    expect(await OrgRoleIndicator({ organization: ORG_IDENTITY })).toBeNull();
  });

  it("shows the owner role and switch-enabled workspace link when not already acting as the organization", async () => {
    const tree = await OrgRoleIndicator({ organization: ORG_IDENTITY });
    expect(collectText(tree)).toContain("You own this organization");
    expect(collectText(tree)).toContain("Open workspace");
    expect(collectHrefs(tree)).toContain(`/${ORG}/workspace`);
    expect(collectSwitchLinks(tree)).toContainEqual(
      expect.objectContaining({
        did: ORG,
        href: `/${ORG}/workspace`,
        actingAs: false,
        previousDid: USER,
      }),
    );
  });

  it("omits the workspace link when already acting as the organization", async () => {
    mocks.getActingAs.mockResolvedValueOnce(ORG);
    const tree = await OrgRoleIndicator({ organization: ORG_IDENTITY });
    expect(collectText(tree)).toContain("You own this organization");
    expect(collectText(tree)).not.toContain("Open workspace");
  });
});

describe("OrgTeamCard", () => {
  it("renders nothing and never queries CGS group members for non-members or signed-out visitors", async () => {
    mocks.getMemberships.mockResolvedValueOnce(null);
    expect(await OrgTeamCard({ organization: ORG_IDENTITY })).toBeNull();
    expect(mocks.getGroupMembers).not.toHaveBeenCalled();

    mocks.getMemberships.mockResolvedValueOnce([{ groupDid: OTHER_ORG, role: "owner" }]);
    expect(await OrgTeamCard({ organization: ORG_IDENTITY })).toBeNull();
    expect(mocks.getGroupMembers).not.toHaveBeenCalled();
  });

  it("lists owner before admins and members, marks visibility, and omits Manage", async () => {
    const tree = await OrgTeamCard({ organization: ORG_IDENTITY });
    const text = collectText(tree);
    expect(text).toContain("Team");
    expect(text).toContain("Visible to members");
    expect(text).not.toContain("Manage");
    // Owner appears before Admin, who appears before Member.
    expect(text.indexOf("Holke")).toBeLessThan(text.indexOf("Maya"));
    expect(text.indexOf("Maya")).toBeLessThan(text.indexOf("Sam"));
  });

  it("caps the right-rail list at 6 members and switches on View all N members when not acting as the org", async () => {
    const extraMembers: GroupMember[] = Array.from({ length: 8 }, (_, i) => ({
      did: `did:plc:member${i}111111111111111111`,
      role: i === 0 ? "owner" : i < 3 ? "admin" : "member",
      addedAt: "2026-12-01T00:00:00Z",
    }));
    mocks.getGroupMembers.mockResolvedValueOnce(extraMembers);
    mocks.getActorCards.mockResolvedValueOnce(
      extraMembers.map((m, i) => ({
        did: m.did,
        handle: `person${i}.certified.one`,
        displayName: `Person ${i}`,
        description: null,
        avatarUrl: null,
        isOrganization: false,
      })),
    );

    const tree = await OrgTeamCard({ organization: ORG_IDENTITY });
    const text = collectText(tree);
    expect(text).toContain("Person 0");
    expect(text).toContain("Person 5");
    expect(text).not.toContain("Person 6");
    expect(text).not.toContain("Person 7");
    expect(text).toContain("View all 8 members");
    expect(collectHrefs(tree)).toContain(`/${ORG}/workspace/members`);
    expect(collectSwitchLinks(tree)).toContainEqual(
      expect.objectContaining({
        did: ORG,
        href: `/${ORG}/workspace/members`,
        actingAs: false,
        previousDid: USER,
      }),
    );
  });

  it("skips redundant error logging when the session store is unavailable", async () => {
    mocks.getMemberships.mockRejectedValueOnce(new MockSessionUnavailableError("valkey down"));
    expect(await OrgTeamCard({ organization: ORG_IDENTITY })).toBeNull();
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("propagates getGroupMembers failures for confirmed members so TileSlot shows its retryable error banner", async () => {
    mocks.getGroupMembers.mockRejectedValueOnce(new Error("CGS unavailable"));
    await expect(OrgTeamCard({ organization: ORG_IDENTITY })).rejects.toThrow("CGS unavailable");
  });

  it("shows an expired-session notice inside the Team card when getGroupMembers reports expired", async () => {
    mocks.getGroupMembers.mockResolvedValueOnce("expired");
    const tree = await OrgTeamCard({ organization: ORG_IDENTITY });
    const text = collectText(tree);
    expect(text).toContain("Team");
    expect(text).toContain("Visible to members");
    expect(text).not.toContain("Manage");
    expect(text).toContain("Sign in again to see this organization's members.");
    expect(mocks.getActorCards).not.toHaveBeenCalled();
  });
});
