import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  RecordResolutionError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityDraft } from "./activity";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  canEdit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkContext: vi.fn(),
  latestCommit: vi.fn<(...args: unknown[]) => Promise<string>>(),
  sdkUpdateActivity: vi.fn(),
  sdkDeleteActivity: vi.fn(),
  activityIndexed: vi.fn(),
  getIndexedActivityCid: vi.fn(),
  getProjectsWith: vi.fn(),
  readRepositoryFor: vi.fn(),
  getDid: vi.fn(),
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
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/latest-commit", () => ({
  latestCommit: (...args: unknown[]) => mocks.latestCommit(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  activityIndexed: (...args: unknown[]) => mocks.activityIndexed(...args),
  getIndexedActivityCid: (...args: unknown[]) => mocks.getIndexedActivityCid(...args),
  getProjectsWith: (...args: unknown[]) => mocks.getProjectsWith(...args),
}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({
  readRepositoryFor: (...args: unknown[]) => mocks.readRepositoryFor(...args),
}));
vi.mock("@/server/external/identity", () => ({
  getDid: (...args: unknown[]) => mocks.getDid(...args),
  safeFetch: fetch,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/activity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/activity")>()),
  updateActivity: (...args: unknown[]) => mocks.sdkUpdateActivity(...args),
  deleteActivity: (...args: unknown[]) => mocks.sdkDeleteActivity(...args),
}));

import { deleteActivity, updateActivity } from "./activity";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const ALICE = "did:plc:alic11111111111111111111";
const ACT_URI = `at://${ORG}/org.hypercerts.claim.activity/act1`;
const PROJ_URI = `at://${ORG}/org.hypercerts.collection/proj1`;
const OWN_LOC = `at://${ORG}/app.certified.location/loc1`;
const FOREIGN_LOC = "at://did:plc:foreign1111111111111111/app.certified.location/loc2";
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;
const KEPT_NONE = { description: false, workScope: false };

const baseDraft = (overrides: Partial<ActivityDraft> = {}): ActivityDraft => ({
  title: "Tree planting",
  shortDescription: "Planted 500 native trees.",
  description: "",
  startDate: "2026-03-01",
  endDate: "2026-03-10",
  workScope: "Reforestation",
  contributors: [],
  image: null,
  location: null,
  ...overrides,
});

function storedActivity(value: Record<string, unknown> = {}) {
  return {
    did: ORG,
    getRecord: vi.fn(async () => ({
      cid: "bafy1",
      value: {
        $type: "org.hypercerts.claim.activity",
        title: "Old",
        shortDescription: "Old summary",
        startDate: "2026-03-01T12:34:56Z",
        ...value,
      },
    })),
  };
}

function linkedContributors(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    contributorIdentity: {
      uri: `at://did:plc:foreign1111111111111111/org.hypercerts.claim.contributorInformation/c${i}`,
      cid: `bafyc${i}`,
    },
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.canEdit.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
  mocks.latestCommit.mockResolvedValue("bafycommit");
  mocks.countInWindow.mockResolvedValue(1);
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.getDid.mockResolvedValue(ALICE);
  mocks.readRepositoryFor.mockResolvedValue(storedActivity());
  mocks.getProjectsWith.mockResolvedValue([]);
  mocks.sdkUpdateActivity.mockResolvedValue({ uri: ACT_URI, cid: "bafyact2" });
  mocks.sdkDeleteActivity.mockResolvedValue(undefined);
});

describe("updateActivity image and contributor checks", () => {
  it("refuses spoofed non-image bytes claiming an image MIME type", async () => {
    const spoofed = new Blob(["<svg onload=alert(1)>"], { type: "image/png" });
    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ image: spoofed }),
      KEPT_NONE,
    );
    expect(res).toMatchObject({
      ok: false,
      fields: { image: "Use a JPEG, PNG or WebP image." },
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();
  });

  it("stores an uploaded image under the MIME type detected from its magic bytes", async () => {
    const jpegAsPng = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: "image/png" });
    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ image: jpegAsPng }),
      KEPT_NONE,
    );
    expect(res.ok).toBe(true);
    const stored = mocks.sdkUpdateActivity.mock.calls[0]?.[1]?.image;
    expect(stored).toBeInstanceOf(Blob);
    expect(stored.type).toBe("image/jpeg");
  });

  it("resolves contributor handles to DIDs before writing", async () => {
    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ contributors: [{ identity: "@alice.bsky.social", role: "Lead", share: "1" }] }),
      KEPT_NONE,
    );
    expect(res.ok).toBe(true);
    expect(mocks.sdkUpdateActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        contributors: [{ identity: { inline: ALICE }, details: { inline: "Lead" }, weight: "1" }],
      }),
      { repo: ORG, swapCommit: "bafycommit" },
    );
  });

  it("reports a field error when a contributor handle resolves to no account", async () => {
    mocks.getDid.mockResolvedValueOnce(null);
    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ contributors: [{ identity: "missing.example.com", role: "", share: "" }] }),
      KEPT_NONE,
    );
    expect(res).toMatchObject({
      ok: false,
      fields: { "contributors[0].identity": expect.stringContaining("No account") },
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();
  });
});

describe("updateActivity field preservation and reference caps", () => {
  it("skips kept fields, preserves the original startDate timestamp suffix, and expires containing project tags", async () => {
    mocks.getProjectsWith.mockResolvedValueOnce([{ uri: PROJ_URI }]);
    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ image: { kept: "https://cdn.bsky.app/existing.jpg" } }),
      { description: true, workScope: true },
    );

    expect(res).toEqual({ ok: true, href: `/${ORG}/activity/act1`, indexed: true });
    const patchArg = mocks.sdkUpdateActivity.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(patchArg.startDate).toBe("2026-03-01T12:34:56Z");
    expect("description" in patchArg).toBe(false);
    expect("workScope" in patchArg).toBe(false);
    expect("image" in patchArg).toBe(false);
    expect(mocks.sdkUpdateActivity).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      repo: ORG,
      swapCommit: "bafycommit",
    });
    const tags = mocks.updateTag.mock.calls.flat();
    expect(tags).toEqual(
      expect.arrayContaining([
        `activities:${ORG}`,
        `feed:${ORG}`,
        "explore",
        `project:${PROJ_URI}`,
      ]),
    );
  });

  it("omits locations from the patch when the primary location is unchanged, even with foreign extra locations", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce(
      storedActivity({
        locations: [
          { uri: OWN_LOC, cid: "bafy1" },
          { uri: FOREIGN_LOC, cid: "bafy2" },
        ],
      }),
    );

    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ location: { kind: "saved", uri: OWN_LOC, name: "Kept", point: null } }),
      KEPT_NONE,
    );

    expect(res.ok).toBe(true);
    const patchArg = mocks.sdkUpdateActivity.mock.calls[0]?.[1] as Record<string, unknown>;
    expect("locations" in patchArg).toBe(false);
  });

  it("omits contributors from the patch when inline rows are unchanged, even with >20 foreign linked refs", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce(
      storedActivity({ contributors: linkedContributors(25) }),
    );

    const res = await updateActivity(ORG, "act1", "bafy1", baseDraft(), KEPT_NONE);

    expect(res.ok).toBe(true);
    const patchArg = mocks.sdkUpdateActivity.mock.calls[0]?.[1] as Record<string, unknown>;
    expect("contributors" in patchArg).toBe(false);
  });

  it("rejects changing contributors when more than 20 foreign linked contributor refs are stored", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce(
      storedActivity({ contributors: linkedContributors(25) }),
    );

    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ contributors: [{ identity: "Alice", role: "Lead", share: "1" }] }),
      KEPT_NONE,
    );

    expect(res).toMatchObject({
      ok: false,
      fields: { contributors: expect.stringMatching(/too many linked contributor/i) },
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();
  });

  it("allows changing contributors and primary location at the 20 foreign-contributor and 50 own-location caps", async () => {
    const fiftyOneOwnLocations = Array.from({ length: 51 }, (_, i) => ({
      uri: `at://${ORG}/app.certified.location/loc${i}`,
      cid: `bafyl${i}`,
    }));
    mocks.readRepositoryFor.mockResolvedValueOnce(
      storedActivity({
        contributors: linkedContributors(20),
        locations: fiftyOneOwnLocations,
      }),
    );

    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({
        contributors: [{ identity: "Alice", role: "Lead", share: "1" }],
        location: { kind: "new", name: "Nairobi", point: { lat: -1.29, lng: 36.82 } },
      }),
      KEPT_NONE,
    );

    expect(res.ok).toBe(true);
    expect(mocks.sdkUpdateActivity).toHaveBeenCalledTimes(1);
    expect(mocks.updateTag.mock.calls.flat()).toContain(`locations:${ORG}`);
  });

  it("refuses changing the primary location when stored extra locations include a foreign URI", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce(
      storedActivity({
        locations: [
          { uri: OWN_LOC, cid: "bafy1" },
          { uri: FOREIGN_LOC, cid: "bafy2" },
        ],
      }),
    );

    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ location: { kind: "new", name: "Nairobi", point: { lat: -1.29, lng: 36.82 } } }),
      KEPT_NONE,
    );

    expect(res).toMatchObject({
      ok: false,
      message: expect.stringMatching(/stored locations/i),
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();
  });
});

describe("updateActivity & deleteActivity safety invariants", () => {
  it("enforces the per-user save rate limit before reading the repository or calling the SDK", async () => {
    mocks.countInWindow.mockResolvedValueOnce(31);
    const res = await updateActivity(ORG, "act1", "bafy1", baseDraft(), KEPT_NONE);
    expect(res).toMatchObject({
      ok: false,
      message: expect.stringMatching(/too quickly/i),
    });
    expect(mocks.readRepositoryFor).not.toHaveBeenCalled();
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();
  });

  it("reports CAS conflicts and missing saved locations on updateActivity", async () => {
    mocks.sdkUpdateActivity.mockRejectedValueOnce(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
    );
    const conflict = await updateActivity(ORG, "act1", "bafy1", baseDraft(), KEPT_NONE);
    expect(conflict).toMatchObject({
      ok: false,
      message: expect.stringContaining("changed somewhere else"),
    });

    mocks.sdkUpdateActivity.mockRejectedValueOnce(
      new RecordResolutionError("missing", { target: OWN_LOC, reason: "not_found" }),
    );
    const missingLoc = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ location: { kind: "saved", uri: OWN_LOC, name: "Site", point: null } }),
      KEPT_NONE,
    );
    expect(missingLoc).toMatchObject({
      ok: false,
      fields: { location: expect.stringContaining("saved location") },
    });
  });

  it("surfaces WriteOutcomeUnknownError as an unconfirmed outcome on update and delete", async () => {
    mocks.sdkUpdateActivity.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    const updateRes = await updateActivity(ORG, "act1", "bafy1", baseDraft(), KEPT_NONE);
    expect(updateRes).toMatchObject({
      ok: false,
      message: expect.stringMatching(/couldn't confirm/i),
    });
    expect(mocks.updateTag).not.toHaveBeenCalled();

    mocks.sdkDeleteActivity.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    const deleteRes = await deleteActivity(ORG, "act1");
    expect(deleteRes).toMatchObject({
      ok: false,
      message: expect.stringMatching(/couldn't confirm/i),
    });
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });

  it("deletes an activity and invalidates activity, feed, explore, and containing-project tags", async () => {
    mocks.getProjectsWith.mockResolvedValueOnce([{ uri: PROJ_URI }]);
    const res = await deleteActivity(ORG, "act1");

    expect(res).toEqual({
      ok: true,
      href: `/${ORG}/workspace/projects/activities`,
      indexed: true,
    });
    expect(mocks.sdkDeleteActivity).toHaveBeenCalledWith(
      expect.anything(),
      { activity: { uri: ACT_URI } },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        `activities:${ORG}`,
        `feed:${ORG}`,
        "explore",
        `context:${ACT_URI}`,
        `likes:${ACT_URI}`,
        `project:${PROJ_URI}`,
      ]),
    );
  });
});
