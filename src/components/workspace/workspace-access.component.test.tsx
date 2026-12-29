import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Did } from "@/lib/records/identifiers";
import type { Membership } from "@/server/groups/cgs-members";
import type { ActorDetail } from "@/server/hypercerts/views";

class MockSessionUnavailableError extends Error {}

const mocks = {
  signOut: vi.fn(),
  getUser: vi.fn<() => Promise<{ did: Did } | null>>(),
  getActingAs: vi.fn<() => Promise<Did | null>>(),
  getActor: vi.fn<(actor: Did) => Promise<ActorDetail | null>>(),
  getMemberships: vi.fn<() => Promise<Membership[] | "expired" | null>>(),
  logError: vi.fn(),
};

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  unstable_rethrow: () => {},
}));
vi.mock("@/actions/auth", () => ({
  signOut: (...args: unknown[]) => mocks.signOut(...args),
}));
vi.mock("@/server/auth/dal", () => ({
  getUser: () => mocks.getUser(),
  SessionUnavailableError: MockSessionUnavailableError,
}));
vi.mock("@/server/auth/acting-as", () => ({
  getActingAs: () => mocks.getActingAs(),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getActor: (actor: Did) => mocks.getActor(actor),
}));
vi.mock("@/server/groups/memberships", () => ({
  getMemberships: () => mocks.getMemberships(),
}));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

vi.resetModules();
const { isOwnWorkspace, requireActingAsOrganization, WorkspaceAccessNotice, getWorkspaceDid } =
  await import("./workspace-access");

const USER = "did:plc:user11111111111111111111" as const;
const ORG: Did = "did:plc:org111111111111111111111";
const OTHER_ORG = "did:plc:org222222222222222222222" as const;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ did: USER });
  mocks.getActingAs.mockResolvedValue(USER);
  mocks.getMemberships.mockResolvedValue([{ groupDid: ORG, role: "owner" }]);
  mocks.getActor.mockResolvedValue({
    did: ORG,
    handle: "acme.certified.one",
    displayName: "Acme Org",
    description: null,
    avatarUrl: null,
    isOrganization: true,
  } as ActorDetail);
});

describe("getWorkspaceDid and isOwnWorkspace", () => {
  it("rejects malformed or non-DID workspace parameters with notFound", async () => {
    await expect(getWorkspaceDid(Promise.resolve({ actor: "not-a-did" }))).rejects.toThrow(
      "notFound",
    );
    await expect(getWorkspaceDid(Promise.resolve({ actor: "%E0%A4%A" }))).rejects.toThrow(
      "notFound",
    );
  });

  it("grants access to the signed-in user's own workspace without fetching memberships", async () => {
    await expect(getWorkspaceDid(Promise.resolve({ actor: USER }))).resolves.toBe(USER);
    expect(mocks.getMemberships).not.toHaveBeenCalled();
    await expect(isOwnWorkspace(USER)).resolves.toBe(true);
    await expect(isOwnWorkspace(ORG)).resolves.toBe(false);
  });

  it("grants access to member organizations and denies non-members or signed-out callers", async () => {
    await expect(
      getWorkspaceDid(Promise.resolve({ actor: encodeURIComponent(ORG) })),
    ).resolves.toBe(ORG);

    await expect(getWorkspaceDid(Promise.resolve({ actor: OTHER_ORG }))).resolves.toBeNull();

    mocks.getUser.mockResolvedValueOnce(null);
    await expect(getWorkspaceDid(Promise.resolve({ actor: ORG }))).resolves.toBeNull();
    await expect(isOwnWorkspace(USER)).resolves.toBe(true);
  });

  it("returns null and skips error logging when the session store is unavailable", async () => {
    mocks.getMemberships.mockRejectedValueOnce(new MockSessionUnavailableError("valkey down"));
    await expect(getWorkspaceDid(Promise.resolve({ actor: ORG }))).resolves.toBeNull();
    expect(mocks.logError).not.toHaveBeenCalled();
  });
});

describe("requireActingAsOrganization", () => {
  it("returns signed-out when no user is signed in", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    expect(await requireActingAsOrganization(ORG)).toEqual({ status: "signed-out" });
  });

  it("returns not-a-group for the signed-in user's own personal workspace even while acting as an org", async () => {
    mocks.getActingAs.mockResolvedValueOnce(ORG);
    expect(await requireActingAsOrganization(USER)).toEqual({ status: "not-a-group" });
    expect(mocks.getActor).not.toHaveBeenCalled();
  });

  it("requires switching when viewing an organization page while acting as personal account or another org", async () => {
    expect(await requireActingAsOrganization(ORG)).toEqual({
      status: "switch-required",
      organization: {
        did: ORG,
        handle: "acme.certified.one",
        displayName: "Acme Org",
        avatarUrl: null,
        isOrganization: true,
      },
    });

    mocks.getActingAs.mockResolvedValueOnce(OTHER_ORG);
    expect(await requireActingAsOrganization(ORG)).toEqual({
      status: "switch-required",
      organization: {
        did: ORG,
        handle: "acme.certified.one",
        displayName: "Acme Org",
        avatarUrl: null,
        isOrganization: true,
      },
    });
  });

  it("falls back to a readable organization label if the organization's profile lookup fails", async () => {
    mocks.getActor.mockRejectedValueOnce(new Error("API down"));
    expect(await requireActingAsOrganization(ORG)).toEqual({
      status: "switch-required",
      organization: {
        did: ORG,
        handle: null,
        displayName: "this organization",
        avatarUrl: null,
        isOrganization: true,
      },
    });
  });

  it("grants access when the viewer is acting on behalf of the organization", async () => {
    mocks.getActingAs.mockResolvedValueOnce(ORG);
    expect(await requireActingAsOrganization(ORG)).toEqual({
      status: "ok",
      callerDid: USER,
    });
    expect(mocks.getActor).not.toHaveBeenCalled();
  });
});

describe("WorkspaceAccessNotice", () => {
  it("renders nothing when access is granted", async () => {
    expect(await WorkspaceAccessNotice({ params: Promise.resolve({ actor: ORG }) })).toBeNull();
  });

  it("redirects signed-out visitors to sign in with a return path to the workspace", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    await expect(
      WorkspaceAccessNotice({ params: Promise.resolve({ actor: ORG }) }),
    ).rejects.toThrow(`redirect /sign-in?returnTo=${encodeURIComponent(`/${ORG}/workspace`)}`);
  });

  it("renders a sign-in-again prompt when the session has expired", async () => {
    mocks.getMemberships.mockResolvedValueOnce("expired");
    const element = await WorkspaceAccessNotice({ params: Promise.resolve({ actor: ORG }) });
    expect(element).not.toBeNull();
    if (!element) return;
    renderWithQuery(element);

    expect(
      screen.getByText("Your sign-in has expired. Sign in again to open this workspace."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in again" })).toBeInTheDocument();
  });

  it("renders an access-denied message for non-members", async () => {
    const element = await WorkspaceAccessNotice({ params: Promise.resolve({ actor: OTHER_ORG }) });
    expect(element).not.toBeNull();
    if (!element) return;
    renderWithQuery(element);

    expect(
      screen.getByText(
        "This isn't one of your workspaces. You can open your own and those of the organizations you belong to.",
      ),
    ).toBeInTheDocument();
  });

  it("renders an unavailable message and logs unexpected membership failures", async () => {
    mocks.getMemberships.mockRejectedValueOnce(new Error("CGS timeout"));
    const element = await WorkspaceAccessNotice({ params: Promise.resolve({ actor: ORG }) });
    expect(element).not.toBeNull();
    if (!element) return;
    renderWithQuery(element);

    expect(
      screen.getByText("This workspace can't be loaded right now. Please try again shortly."),
    ).toBeInTheDocument();
    expect(mocks.logError).toHaveBeenCalled();
  });
});
