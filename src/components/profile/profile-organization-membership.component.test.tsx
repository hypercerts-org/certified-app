import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Did } from "@/lib/records/identifiers";
import type { GroupMember, Membership } from "@/server/groups/cgs-members";
import type { ActorCard } from "@/server/hypercerts/views";

class MockSessionUnavailableError extends Error {}

const mocks = {
  push: vi.fn(),
  switchActingAs: vi.fn<(did: Did) => Promise<{ ok: true; previous: Did } | { ok: false }>>(),
  getActingAs: vi.fn<() => Promise<Did | null>>(),
  getMemberships: vi.fn<() => Promise<Membership[] | "expired" | null>>(),
  getGroupMembers: vi.fn<() => Promise<GroupMember[] | "expired" | null>>(),
  getActorCards: vi.fn<(dids: Did[]) => Promise<ActorCard[]>>(),
  logError: vi.fn(),
};

vi.mock("next/navigation", () => ({
  unstable_rethrow: () => {},
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/actions/acting-as", () => ({
  switchActingAs: (did: Did) => mocks.switchActingAs(did),
}));
vi.mock("@/server/auth/acting-as", () => ({
  getActingAs: () => mocks.getActingAs(),
}));
vi.mock("@/server/auth/dal", () => ({
  SessionUnavailableError: MockSessionUnavailableError,
}));
vi.mock("@/server/groups/memberships", () => ({
  getMemberships: () => mocks.getMemberships(),
  getGroupMembers: (...args: unknown[]) => mocks.getGroupMembers(...(args as [])),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getActorCards: (dids: Did[]) => mocks.getActorCards(dids),
}));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

vi.resetModules();
const { OrganizationRoleIndicator, OrganizationTeamCard } = await import(
  "./profile-organization-membership"
);

const USER = "did:plc:user11111111111111111111" as const;
const ADMIN = "did:plc:admn11111111111111111111" as const;
const MEMBER = "did:plc:memb11111111111111111111" as const;
const ORG = "did:plc:org111111111111111111111" as const;
const OTHER_ORG = "did:plc:org222222222222222222222" as const;

const ORG_IDENTITY = {
  did: ORG,
  handle: "acme.certified.one",
  displayName: "Acme Org",
  avatarUrl: null,
  isOrganization: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.switchActingAs.mockResolvedValue({ ok: true, previous: USER });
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

describe("OrganizationRoleIndicator", () => {
  it("renders nothing for signed-out visitors and non-members", async () => {
    mocks.getMemberships.mockResolvedValueOnce(null);
    expect(await OrganizationRoleIndicator({ organization: ORG_IDENTITY })).toBeNull();

    mocks.getMemberships.mockResolvedValueOnce([{ groupDid: OTHER_ORG, role: "owner" }]);
    expect(await OrganizationRoleIndicator({ organization: ORG_IDENTITY })).toBeNull();
  });

  it("shows the owner role and switches into the organization workspace when clicked", async () => {
    const element = await OrganizationRoleIndicator({ organization: ORG_IDENTITY });
    expect(element).not.toBeNull();
    if (!element) return;
    const { user } = renderWithQuery(element);

    expect(screen.getByText("You own this organization")).toBeInTheDocument();
    const openWorkspace = screen.getByRole("button", { name: "Open workspace" });
    await user.click(openWorkspace);

    expect(mocks.switchActingAs).toHaveBeenCalledWith(ORG);
    expect(mocks.push).toHaveBeenCalledWith(`/${ORG}/workspace`);
  });

  it("omits the workspace switch action when already acting as the organization", async () => {
    mocks.getActingAs.mockResolvedValueOnce(ORG);
    const element = await OrganizationRoleIndicator({ organization: ORG_IDENTITY });
    expect(element).not.toBeNull();
    if (!element) return;
    renderWithQuery(element);

    expect(screen.getByText("You own this organization")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open workspace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open workspace" })).not.toBeInTheDocument();
  });
});

describe("OrganizationTeamCard", () => {
  it("renders nothing and never queries CGS group members for non-members or signed-out visitors", async () => {
    mocks.getMemberships.mockResolvedValueOnce(null);
    expect(await OrganizationTeamCard({ organization: ORG_IDENTITY })).toBeNull();
    expect(mocks.getGroupMembers).not.toHaveBeenCalled();

    mocks.getMemberships.mockResolvedValueOnce([{ groupDid: OTHER_ORG, role: "owner" }]);
    expect(await OrganizationTeamCard({ organization: ORG_IDENTITY })).toBeNull();
    expect(mocks.getGroupMembers).not.toHaveBeenCalled();
  });

  it("lists owner before admins and members, marks visibility, and omits Manage", async () => {
    const element = await OrganizationTeamCard({ organization: ORG_IDENTITY });
    expect(element).not.toBeNull();
    if (!element) return;
    renderWithQuery(element);

    expect(screen.getByRole("heading", { level: 2, name: "Team" })).toBeInTheDocument();
    expect(screen.getByText("Visible to members")).toBeInTheDocument();
    expect(screen.queryByText(/Manage/i)).not.toBeInTheDocument();

    const list = screen.getByRole("list", { name: "Organization team" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByRole("link", { name: /Holke/ })).toHaveAttribute(
      "href",
      "/holke.certified.one",
    );
    expect(within(rows[0]).getByText("Owner")).toBeInTheDocument();
    expect(within(rows[1]).getByRole("link", { name: /Maya/ })).toHaveAttribute(
      "href",
      "/maya.certified.one",
    );
    expect(within(rows[1]).getByText("Admin")).toBeInTheDocument();
    expect(within(rows[2]).getByRole("link", { name: /Sam/ })).toHaveAttribute(
      "href",
      "/sam.certified.one",
    );
    expect(within(rows[2]).getByText("Member")).toBeInTheDocument();
  });

  it("caps the right-rail list at 6 members and switches before navigating to all members", async () => {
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

    const element = await OrganizationTeamCard({ organization: ORG_IDENTITY });
    expect(element).not.toBeNull();
    if (!element) return;
    const { user } = renderWithQuery(element);

    const list = screen.getByRole("list", { name: "Organization team" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByRole("link", { name: /Person 0/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Person 5/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Person 6/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Person 7/ })).not.toBeInTheDocument();

    const viewAll = screen.getByRole("button", { name: "View all 8 members" });
    await user.click(viewAll);
    expect(mocks.switchActingAs).toHaveBeenCalledWith(ORG);
    expect(mocks.push).toHaveBeenCalledWith(`/${ORG}/workspace/members`);
  });

  it("renders a direct link to all members when already acting as the organization", async () => {
    const extraMembers: GroupMember[] = Array.from({ length: 7 }, (_, i) => ({
      did: `did:plc:member${i}111111111111111111`,
      role: i === 0 ? "owner" : "member",
      addedAt: "2026-12-01T00:00:00Z",
    }));
    mocks.getActingAs.mockResolvedValueOnce(ORG);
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

    const element = await OrganizationTeamCard({ organization: ORG_IDENTITY });
    expect(element).not.toBeNull();
    if (!element) return;
    renderWithQuery(element);

    expect(screen.getByRole("link", { name: "View all 7 members" })).toHaveAttribute(
      "href",
      `/${ORG}/workspace/members`,
    );
  });

  it("skips redundant error logging when the session store is unavailable", async () => {
    mocks.getMemberships.mockRejectedValueOnce(new MockSessionUnavailableError("valkey down"));
    expect(await OrganizationTeamCard({ organization: ORG_IDENTITY })).toBeNull();
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("propagates getGroupMembers failures for confirmed members so TileSlot shows its error banner", async () => {
    mocks.getGroupMembers.mockRejectedValueOnce(new Error("CGS unavailable"));
    await expect(OrganizationTeamCard({ organization: ORG_IDENTITY })).rejects.toThrow(
      "CGS unavailable",
    );
  });

  it("shows an expired-session notice inside the Team card when getGroupMembers reports expired", async () => {
    mocks.getGroupMembers.mockResolvedValueOnce("expired");
    const element = await OrganizationTeamCard({ organization: ORG_IDENTITY });
    expect(element).not.toBeNull();
    if (!element) return;
    renderWithQuery(element);

    expect(screen.getByRole("heading", { level: 2, name: "Team" })).toBeInTheDocument();
    expect(screen.getByText("Visible to members")).toBeInTheDocument();
    expect(screen.queryByText(/Manage/i)).not.toBeInTheDocument();
    expect(
      screen.getByText("Sign in again to see this organization's members."),
    ).toBeInTheDocument();
    expect(mocks.getActorCards).not.toHaveBeenCalled();
  });
});
