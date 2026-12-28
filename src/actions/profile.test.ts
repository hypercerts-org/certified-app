import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tooFast } from "@/server/hypercerts/write/write-messages";
import type { OrganizationPatch } from "./profile";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  canEdit: vi.fn(),
  readRepositoryFor: vi.fn(),
  readProfileDetails: vi.fn(),
  readOrganizationDetails: vi.fn(),
  updateProfile: vi.fn(),
  updateOrganization: vi.fn(),
  sdkContext: vi.fn(),
  getIndexedProfile: vi.fn(),
  getIndexedOrganizationCid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  withinRateLimit: vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => true),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/http/rate-limit", () => ({
  withinRateLimit: (...args: unknown[]) => mocks.withinRateLimit(...args),
}));
vi.mock("@/server/groups/cgs-members", () => ({
  canEdit: (...args: unknown[]) => mocks.canEdit(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getIndexedProfile: (...args: unknown[]) => mocks.getIndexedProfile(...args),
  getIndexedOrganizationCid: (...args: unknown[]) => mocks.getIndexedOrganizationCid(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/hypercerts/write/sdk")>();
  return {
    ...actual,
    sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
    writeTo: (session: { did: string }, repo: string) =>
      repo === session.did ? undefined : { repo },
  };
});
vi.mock("@hypercerts-org/sdk/actor", () => ({
  updateProfile: (...args: unknown[]) => mocks.updateProfile(...args),
}));
vi.mock("@hypercerts-org/sdk/organization", () => ({
  updateOrganization: (...args: unknown[]) => mocks.updateOrganization(...args),
}));
vi.mock("@/server/hypercerts/write/latest-commit", () => ({
  latestCommit: async () => "bafycommit",
}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({
  readRepositoryFor: (...args: unknown[]) => mocks.readRepositoryFor(...args),
  readProfileDetails: (...args: unknown[]) => mocks.readProfileDetails(...args),
  readOrganizationDetails: (...args: unknown[]) => mocks.readOrganizationDetails(...args),
}));

const { saveOrganizationFields, saveProfileFields } = await import("./profile");

const USER = "did:plc:user11111111111111111111";
const GROUP = "did:plc:group22222222222222222222";
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;
const FAKE_REPO = { did: USER };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.canEdit.mockResolvedValue(true);
  mocks.readRepositoryFor.mockResolvedValue(FAKE_REPO);
  mocks.sdkContext.mockResolvedValue({ ctx: true });
  mocks.waitForIndex.mockResolvedValue(true);
});

describe("saveProfileFields", () => {
  it("refuses what the settings wouldn't send before calling auth", async () => {
    expect(
      await saveProfileFields({
        repo: USER,
        expectedCid: null,
        patch: { website: "javascript:alert(1)" },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      await saveProfileFields({
        repo: USER,
        expectedCid: null,
        patch: { avatar: "photo.png" as unknown as Blob },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("patches the profile via SDK updateProfile, waits for index, and expires actor and explore tags", async () => {
    const saved = {
      cid: "bafynew",
      displayName: "Ada",
      description: "",
      website: "https://ada.example",
      avatarUrl: null,
      bannerUrl: null,
    };
    mocks.updateProfile.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.profile/self`,
      cid: "bafynew",
    });
    mocks.readProfileDetails.mockResolvedValueOnce(saved);

    const res = await saveProfileFields({
      repo: USER,
      expectedCid: "bafyprev",
      patch: { displayName: " Ada ", description: "", website: "ada.example" },
    });

    expect(res).toEqual({ ok: true, data: saved });
    expect(mocks.updateProfile).toHaveBeenCalledWith(
      { ctx: true },
      {
        profile: { cid: "bafyprev" },
        displayName: "Ada",
        description: null,
        website: "https://ada.example",
      },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`actor:${USER}`, "explore"]);
  });

  it("refuses a group's profile to a member who isn't its admin or owner", async () => {
    mocks.canEdit.mockResolvedValueOnce(false);
    const res = await saveProfileFields({
      repo: GROUP,
      expectedCid: null,
      patch: { displayName: "Group" },
    });
    expect(res).toEqual({
      ok: false,
      reason: "forbidden",
      message: "Only the account itself and a group's admins and owners can edit this profile.",
    });
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });

  it("reports a saved change it can't read back as unknown, not failed", async () => {
    mocks.updateProfile.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.profile/self`,
      cid: "bafynew",
    });
    mocks.readProfileDetails.mockRejectedValueOnce(new Error("PDS down"));
    const res = await saveProfileFields({
      repo: USER,
      expectedCid: "bafyprev",
      patch: { displayName: "Ada" },
    });
    expect(res).toEqual({
      ok: false,
      reason: "unknown",
      message:
        "Your changes were saved, but we couldn't load the updated profile. Reload to see them.",
    });
    // The page still shows the save: its cached pages were expired first.
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`actor:${USER}`, "explore"]);
  });
});

describe("pictures", () => {
  it("saves a new avatar in a group's profile, and only that", async () => {
    const saved = { cid: "bafyavatar", avatarUrl: "https://cdn.example/avatar.jpg" };
    mocks.updateProfile.mockResolvedValueOnce({ cid: "bafyavatar" });
    mocks.readProfileDetails.mockResolvedValueOnce(saved);
    const avatar = new File([new Uint8Array(4)], "photo.png", { type: "image/png" });

    const res = await saveProfileFields({
      repo: GROUP,
      expectedCid: "bafyprev",
      patch: { avatar },
    });

    expect(res).toEqual({ ok: true, data: saved });
    expect(mocks.updateProfile).toHaveBeenCalledWith(
      { ctx: true },
      { avatar, profile: { cid: "bafyprev" } },
      { repo: GROUP },
    );
  });

  it("removes an organization's logo", async () => {
    mocks.updateOrganization.mockResolvedValueOnce({ cid: "bafynologo" });
    mocks.readOrganizationDetails.mockResolvedValueOnce({ cid: "bafynologo", logoUrl: null });

    const res = await saveOrganizationFields({
      repo: USER,
      expectedCid: "bafyprev",
      patch: { logo: null },
    });

    expect(res).toEqual({ ok: true, data: { cid: "bafynologo", logoUrl: null } });
    expect(mocks.updateOrganization).toHaveBeenCalledWith(
      { ctx: true },
      { logo: null, organization: { cid: "bafyprev" } },
      undefined,
    );
  });
});

describe("saveOrganizationFields", () => {
  it("refuses what the settings wouldn't send before touching auth", async () => {
    const patches = [
      { urls: [{ url: "javascript:void(0)", label: "Bad" }] },
      { visibility: "hidden" as "public" },
      { legalName: 5 as unknown as string },
      { removeLocationUri: "not-a-uri" },
    ];
    for (const patch of patches) {
      expect(await saveOrganizationFields({ repo: USER, expectedCid: null, patch })).toMatchObject({
        ok: false,
        reason: "invalid",
      });
    }
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("removes emptied fields, dates by the day, and leaves the label out of a link without one", async () => {
    mocks.updateOrganization.mockResolvedValue({ cid: "bafyorg" });
    mocks.readOrganizationDetails.mockResolvedValue({ exists: true, cid: "bafyorg" });
    const save = async (patch: OrganizationPatch) => {
      await saveOrganizationFields({ repo: USER, expectedCid: null, patch });
      return mocks.updateOrganization.mock.lastCall?.[1];
    };

    expect(await save({ legalName: " ", organizationType: [], urls: [], foundedDate: "" })).toEqual(
      { legalName: null, organizationType: null, urls: null, foundedDate: null },
    );
    expect(await save({ foundedDate: "2020-01-02" })).toEqual({
      foundedDate: "2020-01-02T00:00:00.000Z",
    });
    const links = [
      { url: "https://a.example", label: "" },
      { url: "https://b.example", label: "B" },
    ];
    expect(await save({ urls: links })).toEqual({
      urls: [{ url: "https://a.example" }, { url: "https://b.example", label: "B" }],
    });
    expect(await save({ location: null })).toEqual({ location: null });
  });

  it("passes new location directly to SDK updateOrganization and expires locations tag", async () => {
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafyorg",
      location: { uri: `at://${USER}/app.certified.location/loc1`, cid: "bafyloc", created: true },
    });
    mocks.readOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      locationUri: `at://${USER}/app.certified.location/loc1`,
    });

    const res = await saveOrganizationFields({
      repo: USER,
      expectedCid: null,
      patch: {
        location: { kind: "new", name: "Stockholm", point: { lat: 59.33, lng: 18.07 } },
      },
    });

    expect(res).toMatchObject({ ok: true, data: { cid: "bafyorg" } });
    expect(mocks.updateOrganization).toHaveBeenCalledWith(
      { ctx: true },
      {
        location: expect.objectContaining({ name: "Stockholm" }),
      },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `actor:${USER}`,
      "explore",
      `locations:${USER}`,
    ]);
  });

  // Featured and the graph are kept for hours: "Unlisted" must not wait for them.
  it("refreshes Featured and the graph when an organization changes its visibility", async () => {
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafyorg",
    });
    mocks.readOrganizationDetails.mockResolvedValueOnce({ exists: true, cid: "bafyorg" });

    await saveOrganizationFields({
      repo: USER,
      expectedCid: null,
      patch: { visibility: "unlisted" },
    });

    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `actor:${USER}`,
      "explore",
      "featured",
      "network-graph",
    ]);
  });

  // A group's edit that adds a location is one CGS applyWrites, which checks no
  // record's CID: only the repository's latest commit stops it from overwriting
  // a change that lands between the SDK's read and the write.
  it("makes a group's edit conditional on the group repository's latest commit", async () => {
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${GROUP}/app.certified.actor.organization/self`,
      cid: "bafyorg",
    });
    mocks.readOrganizationDetails.mockResolvedValueOnce({ exists: true, cid: "bafyorg" });

    await saveOrganizationFields({
      repo: GROUP,
      expectedCid: "bafyprev",
      patch: { legalName: "Updated" },
    });

    expect(mocks.updateOrganization).toHaveBeenCalledWith({ ctx: true }, expect.anything(), {
      repo: GROUP,
      swapCommit: "bafycommit",
    });
  });

  it("surfaces InvalidSwap conflict and WriteOutcomeUnknownError accurately", async () => {
    mocks.updateOrganization.mockRejectedValueOnce(
      new WriteRejectedError("changed", [], { status: 400, code: "InvalidSwap" }),
    );
    expect(
      await saveOrganizationFields({
        repo: USER,
        expectedCid: "bafyold",
        patch: { legalName: "Updated" },
      }),
    ).toMatchObject({ ok: false, reason: "conflict" });

    mocks.updateOrganization.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    expect(
      await saveOrganizationFields({
        repo: USER,
        expectedCid: null,
        patch: {
          location: { kind: "new", name: "Stockholm", point: { lat: 59.33, lng: 18.07 } },
        },
      }),
    ).toMatchObject({ ok: false, reason: "unknown" });
  });

  it("caps foreign stored additionalLocations at 20 and allows shrinking over-cap lists in the app", async () => {
    mocks.readOrganizationDetails.mockReset();
    const tooManyForeign = Array.from(
      { length: 21 },
      (_, i) => `at://did:plc:foreign1111111111111111/app.certified.location/loc${i}`,
    );
    mocks.readOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: tooManyForeign,
    });
    const foreign = await saveOrganizationFields({
      repo: USER,
      expectedCid: "bafyorg",
      patch: {
        removeLocationUri: `at://${USER}/app.certified.location/missing`,
      },
    });
    expect(foreign).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.updateOrganization).not.toHaveBeenCalled();

    // Removing when <= 20 foreign entries remain succeeds (even if 2+ foreign entries existed).
    const twoForeign = [
      "at://did:plc:foreign1111111111111111/app.certified.location/loc1",
      "at://did:plc:foreign1111111111111111/app.certified.location/loc2",
    ];
    mocks.readOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: twoForeign,
    });
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafyclean",
    });
    mocks.readOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyclean",
      additionalLocationUris: [twoForeign[1]],
    });
    const removedForeign = await saveOrganizationFields({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { removeLocationUri: twoForeign[0] },
    });
    expect(removedForeign).toMatchObject({ ok: true, data: { cid: "bafyclean" } });
    mocks.updateOrganization.mockClear();

    // Shrinking a 52-item own-repo list succeeds so organizations can clean up in the app.
    const fiftyTwoOwn = Array.from(
      { length: 52 },
      (_, i) => `at://${USER}/app.certified.location/loc${i}`,
    );
    mocks.readOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: fiftyTwoOwn,
    });
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafy51",
    });
    mocks.readOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafy51",
      additionalLocationUris: fiftyTwoOwn.slice(1),
    });
    const shrunk = await saveOrganizationFields({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { removeLocationUri: fiftyTwoOwn[0] },
    });
    expect(shrunk).toMatchObject({ ok: true, data: { cid: "bafy51" } });
    mocks.updateOrganization.mockClear();

    // Adding to an over-cap list is still refused.
    mocks.readOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: fiftyTwoOwn,
    });
    const tooMany = await saveOrganizationFields({
      repo: USER,
      expectedCid: "bafyorg",
      patch: {
        addLocation: {
          kind: "new",
          name: "Stockholm",
          point: { lat: 59.33, lng: 18.07 },
        },
      },
    });
    expect(tooMany).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.updateOrganization).not.toHaveBeenCalled();

    // Per-user write rate limit rejects excessive profile/organization saves.
    mocks.withinRateLimit.mockResolvedValueOnce(false);
    const rateLimited = await saveOrganizationFields({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { legalName: "Updated" },
    });
    expect(rateLimited).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:profile:${USER}`, 30);
    expect(mocks.updateOrganization).not.toHaveBeenCalled();
  });
});
