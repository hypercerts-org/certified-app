import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tooFast } from "@/server/hypercerts/write/write-messages";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  canEdit: vi.fn(),
  readRepositoryFor: vi.fn(),
  getProfileDetails: vi.fn(),
  getOrganizationDetails: vi.fn(),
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
vi.mock("@/server/valkey", () => ({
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
  getProfileDetails: (...args: unknown[]) => mocks.getProfileDetails(...args),
  getOrganizationDetails: (...args: unknown[]) => mocks.getOrganizationDetails(...args),
}));

const { saveOrganizationField, saveProfileField, saveProfileMedia } = await import("./profile");

const USER = "did:plc:user11111111111111111111";
const GROUP = "did:plc:group22222222222222222222";
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;
const FAKE_REPO = { did: USER };
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.canEdit.mockResolvedValue(true);
  mocks.readRepositoryFor.mockResolvedValue(FAKE_REPO);
  mocks.sdkContext.mockResolvedValue({ ctx: true });
  mocks.waitForIndex.mockResolvedValue(true);
});

describe("saveProfileField", () => {
  it("rejects unsafe website URLs and >3 languages before calling auth", async () => {
    expect(
      await saveProfileField({
        repo: USER,
        expectedCid: null,
        patch: { website: "javascript:alert(1)" },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      await saveProfileField({
        repo: USER,
        expectedCid: null,
        patch: { langs: ["en", "es", "fr", "de"] },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("patches the profile via SDK updateProfile, waits for index, and expires actor and explore tags", async () => {
    const saved = {
      cid: "bafynew",
      displayName: "Ada",
      description: "",
      pronouns: "she/her",
      website: "https://ada.example",
      langs: ["en"],
      avatarUrl: null,
      bannerUrl: null,
    };
    mocks.updateProfile.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.profile/self`,
      cid: "bafynew",
    });
    mocks.getProfileDetails.mockResolvedValueOnce(saved);

    const res = await saveProfileField({
      repo: USER,
      expectedCid: "bafyprev",
      patch: { pronouns: "she/her", website: "https://ada.example" },
    });

    expect(res).toEqual({ ok: true, data: saved });
    expect(mocks.updateProfile).toHaveBeenCalledWith(
      { ctx: true },
      { profile: { cid: "bafyprev" }, pronouns: "she/her", website: "https://ada.example" },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`actor:${USER}`, "explore"]);
  });

  it("refuses a group's profile to a member who isn't its admin or owner", async () => {
    mocks.canEdit.mockResolvedValueOnce(false);
    const res = await saveProfileField({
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
    mocks.getProfileDetails.mockRejectedValueOnce(new Error("PDS down"));
    const res = await saveProfileField({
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

describe("saveProfileMedia", () => {
  it("rejects files whose magic bytes are not PNG, JPEG, or WebP", async () => {
    const fd = new FormData();
    fd.set("repo", USER);
    fd.set("slot", "avatar");
    fd.set(
      "file",
      new File([new TextEncoder().encode("<svg></svg>")], "evil.png", { type: "image/png" }),
    );

    const res = await saveProfileMedia(fd);
    expect(res).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });

  it("passes a valid PNG Blob to SDK updateProfile for a group repository via CGS { repo }", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce({ did: GROUP });
    mocks.updateProfile.mockResolvedValueOnce({
      uri: `at://${GROUP}/app.certified.actor.profile/self`,
      cid: "bafyavatar",
    });
    mocks.getProfileDetails.mockResolvedValueOnce({
      cid: "bafyavatar",
      avatarUrl: "https://cdn.example/avatar.jpg",
      bannerUrl: null,
    });

    const fd = new FormData();
    fd.set("repo", GROUP);
    fd.set("slot", "avatar");
    fd.set("expectedCid", "bafyprev");
    fd.set("file", new File([PNG_BYTES], "photo.png", { type: "image/png" }));

    const res = await saveProfileMedia(fd);
    expect(res).toEqual({
      ok: true,
      cid: "bafyavatar",
      url: "https://cdn.example/avatar.jpg",
    });
    expect(mocks.updateProfile).toHaveBeenCalledWith(
      { ctx: true },
      { avatar: expect.any(Blob), profile: { cid: "bafyprev" } },
      { repo: GROUP },
    );
  });

  it("removes an organization logo via SDK updateOrganization with logo: null", async () => {
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafynologo",
    });
    mocks.getOrganizationDetails.mockResolvedValueOnce({ cid: "bafynologo", logoUrl: null });

    const fd = new FormData();
    fd.set("repo", USER);
    fd.set("slot", "logo");
    fd.set("expectedCid", "bafyprev");
    fd.set("remove", "true");

    const res = await saveProfileMedia(fd);
    expect(res).toEqual({ ok: true, cid: "bafynologo", url: null });
    expect(mocks.updateOrganization).toHaveBeenCalledWith(
      { ctx: true },
      { logo: null, organization: { cid: "bafyprev" } },
      undefined,
    );
  });
});

describe("saveOrganizationField", () => {
  it("validates publicEmail, foundedDate, and reference URLs before touching auth", async () => {
    expect(
      await saveOrganizationField({
        repo: USER,
        expectedCid: null,
        patch: { publicEmail: "not-an-email" },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      await saveOrganizationField({
        repo: USER,
        expectedCid: null,
        patch: { foundedDate: "2020/01/01" },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      await saveOrganizationField({
        repo: USER,
        expectedCid: null,
        patch: { urls: [{ url: "javascript:void(0)", label: "Bad" }] },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      await saveOrganizationField({
        repo: USER,
        expectedCid: null,
        patch: { urls: Array.from({ length: 51 }, () => ({ url: "", label: "" })) },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("passes new location directly to SDK updateOrganization and expires locations tag", async () => {
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafyorg",
      location: { uri: `at://${USER}/app.certified.location/loc1`, cid: "bafyloc", created: true },
    });
    mocks.getOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      locationUri: `at://${USER}/app.certified.location/loc1`,
    });

    const res = await saveOrganizationField({
      repo: USER,
      expectedCid: null,
      patch: {
        locationChoice: { kind: "new", name: "Stockholm", point: { lat: 59.33, lng: 18.07 } },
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
    mocks.getOrganizationDetails.mockResolvedValueOnce({ exists: true, cid: "bafyorg" });

    await saveOrganizationField({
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
    mocks.getOrganizationDetails.mockResolvedValueOnce({ exists: true, cid: "bafyorg" });

    await saveOrganizationField({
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
      await saveOrganizationField({
        repo: USER,
        expectedCid: "bafyold",
        patch: { legalName: "Updated" },
      }),
    ).toMatchObject({ ok: false, reason: "conflict" });

    mocks.updateOrganization.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    expect(
      await saveOrganizationField({
        repo: USER,
        expectedCid: null,
        patch: {
          locationChoice: { kind: "new", name: "Stockholm", point: { lat: 59.33, lng: 18.07 } },
        },
      }),
    ).toMatchObject({ ok: false, reason: "unknown" });
  });

  it("caps foreign stored additionalLocations at 20 and allows shrinking over-cap lists in the app", async () => {
    mocks.getOrganizationDetails.mockReset();
    const tooManyForeign = Array.from(
      { length: 21 },
      (_, i) => `at://did:plc:foreign1111111111111111/app.certified.location/loc${i}`,
    );
    mocks.getOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: tooManyForeign,
    });
    const foreign = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: {
        removeAdditionalLocationUri: `at://${USER}/app.certified.location/missing`,
      },
    });
    expect(foreign).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.updateOrganization).not.toHaveBeenCalled();

    // Removing when <= 20 foreign entries remain succeeds (even if 2+ foreign entries existed).
    const twoForeign = [
      "at://did:plc:foreign1111111111111111/app.certified.location/loc1",
      "at://did:plc:foreign1111111111111111/app.certified.location/loc2",
    ];
    mocks.getOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: twoForeign,
    });
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafyclean",
    });
    mocks.getOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyclean",
      additionalLocationUris: [twoForeign[1]],
    });
    const removedForeign = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { removeAdditionalLocationUri: twoForeign[0] },
    });
    expect(removedForeign).toMatchObject({ ok: true, data: { cid: "bafyclean" } });
    mocks.updateOrganization.mockClear();

    // Shrinking a 52-item own-repo list succeeds so organizations can clean up in the app.
    const fiftyTwoOwn = Array.from(
      { length: 52 },
      (_, i) => `at://${USER}/app.certified.location/loc${i}`,
    );
    mocks.getOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: fiftyTwoOwn,
    });
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafy51",
    });
    mocks.getOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafy51",
      additionalLocationUris: fiftyTwoOwn.slice(1),
    });
    const shrunk = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { removeAdditionalLocationUri: fiftyTwoOwn[0] },
    });
    expect(shrunk).toMatchObject({ ok: true, data: { cid: "bafy51" } });
    mocks.updateOrganization.mockClear();

    // Adding to an over-cap list is still refused.
    mocks.getOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: fiftyTwoOwn,
    });
    const tooMany = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: {
        addAdditionalLocationChoice: {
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
    const rateLimited = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { legalName: "Updated" },
    });
    expect(rateLimited).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:profile:${USER}`, 30);
    expect(mocks.updateOrganization).not.toHaveBeenCalled();

    // Runtime validation rejects malformed organization fields before touching auth or SDK.
    mocks.getOAuthSession.mockClear();
    const badVisibility = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { visibility: "hidden" as "public" },
    });
    const longLegalName = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { legalName: "A".repeat(2561) },
    });
    const badLang = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { langs: ["en; DROP TABLE"] },
    });
    const badOrgType = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { organizationType: Array.from({ length: 21 }, (_, i) => `t${i}`) },
    });
    const longDesc = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { longDescription: "x".repeat(50_001) },
    });
    expect(badVisibility).toMatchObject({ ok: false, reason: "invalid" });
    expect(longLegalName).toMatchObject({ ok: false, reason: "invalid" });
    expect(badLang).toMatchObject({ ok: false, reason: "invalid" });
    expect(badOrgType).toMatchObject({ ok: false, reason: "invalid" });
    expect(longDesc).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.updateOrganization).not.toHaveBeenCalled();
  });
});
