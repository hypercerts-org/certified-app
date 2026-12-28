import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  canEdit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  readRepositoryFor: vi.fn(),
  getProfileDetails: vi.fn(),
  getOrganizationDetails: vi.fn(),
  updateProfile: vi.fn(),
  updateOrganization: vi.fn(),
  sdkContext: vi.fn(),
  latestCommit: vi.fn<(...args: unknown[]) => Promise<string>>(),
  getIndexedProfile: vi.fn(),
  getIndexedOrganizationCid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/valkey", () => ({
  countInWindow: (...args: unknown[]) => mocks.countInWindow(...args),
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  canEdit: (...args: unknown[]) => mocks.canEdit(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getIndexedProfile: (...args: unknown[]) => mocks.getIndexedProfile(...args),
  getIndexedOrganizationCid: (...args: unknown[]) => mocks.getIndexedOrganizationCid(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/latest-commit", () => ({
  latestCommit: (...args: unknown[]) => mocks.latestCommit(...args),
}));
vi.mock("@hypercerts-org/sdk/actor", () => ({
  updateProfile: (...args: unknown[]) => mocks.updateProfile(...args),
}));
vi.mock("@hypercerts-org/sdk/organization", () => ({
  updateOrganization: (...args: unknown[]) => mocks.updateOrganization(...args),
}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({
  readRepositoryFor: (...args: unknown[]) => mocks.readRepositoryFor(...args),
  getProfileDetails: (...args: unknown[]) => mocks.getProfileDetails(...args),
  getOrganizationDetails: (...args: unknown[]) => mocks.getOrganizationDetails(...args),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));

import { saveOrganizationField, saveProfileField, saveProfileMedia } from "./profile";

const USER = "did:plc:user11111111111111111111";
const GROUP = "did:plc:group22222222222222222222";
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.canEdit.mockResolvedValue(true);
  mocks.readRepositoryFor.mockResolvedValue({ did: USER });
  mocks.sdkContext.mockResolvedValue({ ctx: true });
  mocks.latestCommit.mockResolvedValue("bafycommit");
  mocks.countInWindow.mockResolvedValue(1);
  mocks.waitForIndex.mockResolvedValue(true);
});

describe("saveProfileField", () => {
  it("rejects unsafe website URLs and more than 3 languages before calling auth", async () => {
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

  it("updates the profile, invalidates actor and explore tags, and returns the read-back details", async () => {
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
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`actor:${USER}`, "explore"]),
    );
  });

  it("reports a saved change whose readback fails as unknown after expiring cache tags", async () => {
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

    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`actor:${USER}`, "explore"]),
    );
  });
});

describe("saveProfileMedia", () => {
  it("rejects SVG bytes disguised with an image/png MIME type", async () => {
    const fd = new FormData();
    fd.set("repo", USER);
    fd.set("slot", "avatar");
    fd.set(
      "file",
      new File([new TextEncoder().encode("<svg></svg>")], "evil.png", { type: "image/png" }),
    );

    expect(await saveProfileMedia(fd)).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });

  it("uploads a verified PNG for a group repository via CGS", async () => {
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

  it("removes an organization logo via updateOrganization with logo: null", async () => {
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafynologo",
    });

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
  it("validates email, date, URLs, visibility, langs, and length limits before auth", async () => {
    for (const patch of [
      { publicEmail: "not-an-email" },
      { foundedDate: "2020/01/01" },
      { urls: [{ url: "javascript:void(0)", label: "Bad" }] },
      { visibility: "hidden" as "public" },
      { legalName: "A".repeat(2561) },
      { langs: ["en; DROP TABLE"] },
      { organizationType: Array.from({ length: 21 }, (_, i) => `t${i}`) },
      { longDescription: "x".repeat(50_001) },
    ]) {
      expect(await saveOrganizationField({ repo: USER, expectedCid: null, patch })).toMatchObject({
        ok: false,
        reason: "invalid",
      });
    }
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("expires featured and network-graph tags when organization visibility changes", async () => {
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafyorg",
    });
    mocks.getOrganizationDetails.mockResolvedValueOnce({ exists: true, cid: "bafyorg" });

    const res = await saveOrganizationField({
      repo: USER,
      expectedCid: null,
      patch: { visibility: "unlisted" },
    });

    expect(res).toMatchObject({ ok: true, data: { cid: "bafyorg" } });
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`actor:${USER}`, "explore", "featured", "network-graph"]),
    );
  });

  it("attaches swapCommit via editTo for group edits and maps conflict and unknown failures", async () => {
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

  it("rejects edits when more than 20 foreign additionalLocations remain, while allowing <=20", async () => {
    const twentyOneForeign = Array.from(
      { length: 21 },
      (_, i) => `at://did:plc:foreign1111111111111111/app.certified.location/loc${i}`,
    );
    mocks.getOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: twentyOneForeign,
    });

    expect(
      await saveOrganizationField({
        repo: USER,
        expectedCid: "bafyorg",
        patch: { removeAdditionalLocationUri: `at://${USER}/app.certified.location/missing` },
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.updateOrganization).not.toHaveBeenCalled();

    const twoForeign = twentyOneForeign.slice(0, 2);
    mocks.getOrganizationDetails
      .mockResolvedValueOnce({ exists: true, cid: "bafyorg", additionalLocationUris: twoForeign })
      .mockResolvedValueOnce({
        exists: true,
        cid: "bafyclean",
        additionalLocationUris: [twoForeign[1]],
      });
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafyclean",
    });

    expect(
      await saveOrganizationField({
        repo: USER,
        expectedCid: "bafyorg",
        patch: { removeAdditionalLocationUri: twoForeign[0] },
      }),
    ).toMatchObject({ ok: true, data: { cid: "bafyclean" } });
  });

  it("allows shrinking an over-cap 52-item own-repo location list while blocking additions", async () => {
    const fiftyTwoOwn = Array.from(
      { length: 52 },
      (_, i) => `at://${USER}/app.certified.location/loc${i}`,
    );
    mocks.getOrganizationDetails
      .mockResolvedValueOnce({ exists: true, cid: "bafyorg", additionalLocationUris: fiftyTwoOwn })
      .mockResolvedValueOnce({
        exists: true,
        cid: "bafy51",
        additionalLocationUris: fiftyTwoOwn.slice(1),
      });
    mocks.updateOrganization.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.actor.organization/self`,
      cid: "bafy51",
    });

    const shrunk = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { removeAdditionalLocationUri: fiftyTwoOwn[0] },
    });
    expect(shrunk).toMatchObject({ ok: true, data: { cid: "bafy51" } });

    mocks.getOrganizationDetails.mockResolvedValueOnce({
      exists: true,
      cid: "bafyorg",
      additionalLocationUris: fiftyTwoOwn,
    });
    const added = await saveOrganizationField({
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
    expect(added).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.updateOrganization).toHaveBeenCalledTimes(1);
  });

  it("enforces the per-user save rate limit before calling the SDK", async () => {
    mocks.countInWindow.mockResolvedValueOnce(31);
    const res = await saveOrganizationField({
      repo: USER,
      expectedCid: "bafyorg",
      patch: { legalName: "Updated" },
    });
    expect(res).toMatchObject({ ok: false, reason: "unavailable" });
    expect(mocks.updateOrganization).not.toHaveBeenCalled();
  });
});
