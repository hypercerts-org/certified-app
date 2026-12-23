import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorDetail } from "@/server/hypercerts/views";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: () => {
    throw new Error("redirect");
  },
  unstable_rethrow: () => {},
}));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

const mocks = {
  getUser: vi.fn<() => Promise<{ did: string } | null>>(),
  getActingAs: vi.fn<() => Promise<string | null>>(),
  getActor: vi.fn<(actor: string) => Promise<ActorDetail | null>>(),
  getMemberships: vi.fn(),
  logError: vi.fn(),
};

vi.mock("@/server/auth/dal", () => ({
  getUser: () => mocks.getUser(),
  SessionUnavailableError: class extends Error {},
}));
vi.mock("@/server/auth/acting-as", () => ({ getActingAs: () => mocks.getActingAs() }));
vi.mock("@/server/hypercerts/queries", () => ({
  getActor: (actor: string) => mocks.getActor(actor),
}));
vi.mock("@/server/groups/memberships", () => ({ getMemberships: () => mocks.getMemberships() }));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

const { requireActingAsOrganization } = await import("./workspace-access");

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const OTHER_ORG = "did:plc:org222222222222222222222";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ did: USER });
  mocks.getActingAs.mockResolvedValue(USER);
  mocks.getActor.mockResolvedValue({
    did: ORG,
    handle: "acme.certified.one",
    displayName: "Acme Org",
    description: null,
    avatarUrl: null,
    isOrganization: true,
  } as ActorDetail);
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

  it("requires switching when viewing an organization's members page while acting as personal account or another org", async () => {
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
