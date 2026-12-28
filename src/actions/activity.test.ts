import type { OAuthSession } from "@atproto/oauth-client-node";
import { RecordResolutionError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityDraft } from "./activity";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  mayPublish: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  canEdit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkUpdateActivity: vi.fn(),
  sdkDeleteActivity: vi.fn(),
  activityIndexed: vi.fn(),
  getIndexedActivityCid: vi.fn(),
  getProjectsWith: vi.fn(),
  readRepositoryFor: vi.fn(),
  getDid: vi.fn(),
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
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (...args: unknown[]) => mocks.mayPublish(...args),
  canEdit: (...args: unknown[]) => mocks.canEdit(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  activityIndexed: (...args: unknown[]) => mocks.activityIndexed(...args),
  getIndexedActivityCid: (...args: unknown[]) => mocks.getIndexedActivityCid(...args),
  getProjectsWith: (...args: unknown[]) => mocks.getProjectsWith(...args),
}));
vi.mock("@/server/hypercerts/write/latest-commit", () => ({
  latestCommit: async () => "bafycommit",
}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({
  readRepositoryFor: (...args: unknown[]) => mocks.readRepositoryFor(...args),
}));
vi.mock("@/server/external/identity", () => ({
  getDid: (...args: unknown[]) => mocks.getDid(...args),
  safeFetch: fetch,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/activity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/activity")>();
  return {
    ...actual,
    updateActivity: (...args: unknown[]) => mocks.sdkUpdateActivity(...args),
    deleteActivity: (...args: unknown[]) => mocks.sdkDeleteActivity(...args),
  };
});

const { deleteActivity, updateActivity } = await import("./activity");

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const ALICE = "did:plc:alic11111111111111111111";
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.withinRateLimit.mockResolvedValue(true);
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.mayPublish.mockResolvedValue(true);
  mocks.canEdit.mockResolvedValue(true);
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.getDid.mockResolvedValue(ALICE);
  mocks.readRepositoryFor.mockResolvedValue({
    did: ORG,
    getRecord: vi.fn(async () => ({
      cid: "bafy1",
      value: {
        $type: "org.hypercerts.claim.activity",
        title: "Old",
        shortDescription: "Old summary",
        startDate: "2026-03-01T12:34:56Z",
      },
    })),
  });
  mocks.getProjectsWith.mockResolvedValue([]);
  mocks.sdkUpdateActivity.mockResolvedValue({
    uri: `at://${ORG}/org.hypercerts.claim.activity/act1`,
    cid: "bafyact2",
  });
  mocks.sdkDeleteActivity.mockResolvedValue(undefined);
});

describe("updateActivity checks", () => {
  const update = (draft: ActivityDraft) =>
    updateActivity(ORG, "act1", "bafy1", draft, { description: false, workScope: false });

  // The browser names a file's type; only the bytes say what it is.
  it("stores an uploaded image as the type its bytes show, and refuses one that is no image", async () => {
    const notImage = new Blob(["<svg onload=alert(1)>"], { type: "image/png" });
    const refused = await update(baseDraft({ image: notImage }));
    expect(refused).toMatchObject({
      ok: false,
      fields: { image: "Use a JPEG, PNG or WebP image." },
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();

    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: "image/png" });
    await update(baseDraft({ image: jpeg }));
    const stored = mocks.sdkUpdateActivity.mock.calls[0][1].image;
    expect(stored).toBeInstanceOf(Blob);
    expect(stored.type).toBe("image/jpeg");
  });

  it("refuses malformed arguments from the browser before calling auth", async () => {
    const edited = "The changes couldn't be saved as entered.";
    const kept = { description: false, workScope: false };
    for (const draft of [
      baseDraft({ startDate: "1 March" }),
      baseDraft({ contributors: [{ identity: "x", role: "y" } as never] }),
      { ...baseDraft(), location: undefined } as never,
    ]) {
      expect(await updateActivity(ORG, "act1", "bafy1", draft, kept)).toEqual({
        ok: false,
        message: edited,
      });
    }
    expect(await updateActivity(ORG, "act1", "", baseDraft(), kept)).toMatchObject({
      message: edited,
    });
    expect(await updateActivity(ORG, "act1", "bafy1", baseDraft(), {} as never)).toMatchObject({
      message: edited,
    });
    expect(await deleteActivity("alice", "act1")).toEqual({
      ok: false,
      message: "This activity couldn't be deleted.",
    });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("validates dates and required fields before calling auth or SDK", async () => {
    const bad = await update(
      baseDraft({ title: " ", startDate: "2026-05-10", endDate: "2026-05-01" }),
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.fields?.title).toBeDefined();
      expect(bad.fields?.endDate).toBeDefined();
    }
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("resolves contributor handles to DIDs, and reports one that resolves to no account", async () => {
    await update(
      baseDraft({ contributors: [{ identity: "@alice.bsky.social", role: "Lead", share: "1" }] }),
    );
    expect(mocks.sdkUpdateActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        contributors: [{ identity: { inline: ALICE }, details: { inline: "Lead" }, weight: "1" }],
      }),
      { repo: ORG, swapCommit: "bafycommit" },
    );

    mocks.getDid.mockResolvedValueOnce(null);
    const missing = await update(
      baseDraft({ contributors: [{ identity: "missing.example.com", role: "", share: "" }] }),
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.fields?.["contributors[0].identity"]).toContain("No account");
  });
});

describe("updateActivity & deleteActivity", () => {
  const PROJ_URI = `at://${ORG}/org.hypercerts.collection/proj1`;
  const ACT_URI = `at://${ORG}/org.hypercerts.claim.activity/act1`;

  it("enforces edit authorization and reports CAS conflicts and missing saved locations on updateActivity", async () => {
    mocks.canEdit.mockResolvedValueOnce(false);
    const forbidden = await updateActivity(ORG, "act1", "bafy1", baseDraft(), {
      description: false,
      workScope: false,
    });
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.message).toContain("admins and owners");
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();

    mocks.sdkUpdateActivity.mockRejectedValueOnce(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
    );
    const conflict = await updateActivity(ORG, "act1", "bafy1", baseDraft(), {
      description: false,
      workScope: false,
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.message).toContain("changed somewhere else");

    const savedUri = `at://${ORG}/app.certified.location/loc1`;
    mocks.sdkUpdateActivity.mockRejectedValueOnce(
      new RecordResolutionError("missing", { target: savedUri, reason: "not_found" }),
    );
    const missingLoc = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ location: { kind: "saved", uri: savedUri, name: "Site", point: null } }),
      { description: false, workScope: false },
    );
    expect(missingLoc.ok).toBe(false);
    if (!missingLoc.ok) expect(missingLoc.fields?.location).toContain("saved location");
  });

  it("updates an activity via SDK, skips kept fields, preserves timestamp suffix, and expires containing project tags", async () => {
    mocks.getProjectsWith.mockResolvedValueOnce([{ uri: PROJ_URI }]);
    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ image: { kept: "https://cdn.bsky.app/existing.jpg" } }),
      { description: true, workScope: true },
    );

    expect(res).toEqual({ ok: true, href: `/${ORG}/activity/act1`, indexed: true });
    expect(mocks.sdkUpdateActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        activity: { uri: ACT_URI, cid: "bafy1" },
        startDate: "2026-03-01T12:34:56Z",
      }),
      { repo: ORG, swapCommit: "bafycommit" },
    );
    const patchArg = mocks.sdkUpdateActivity.mock.calls[0]?.[1] as Record<string, unknown>;
    expect("description" in patchArg).toBe(false);
    expect("workScope" in patchArg).toBe(false);
    expect("image" in patchArg).toBe(false);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${PROJ_URI}`);
  });

  it("deletes an activity via SDK and expires activity, feed, explore, and containing project tags", async () => {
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
    expect(mocks.updateTag).toHaveBeenCalledWith(`activities:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${PROJ_URI}`);
  });

  it("omits unchanged locations/contributors, caps changed foreign refs, and enforces per-user save rate limits", async () => {
    mocks.sdkUpdateActivity.mockResolvedValue({
      uri: `at://${ORG}/org.hypercerts.claim.activity/act1`,
      cid: "bafy2",
    });

    // Unchanged primary location omits `locations` from the SDK patch even if
    // the stored record carries a foreign extra location.
    const ownLoc = `at://${ORG}/app.certified.location/loc1`;
    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: ORG,
      getRecord: vi.fn(async () => ({
        cid: "bafy1",
        value: {
          $type: "org.hypercerts.claim.activity",
          title: "Old",
          shortDescription: "Old summary",
          locations: [
            { uri: ownLoc, cid: "bafy1" },
            {
              uri: "at://did:plc:foreign1111111111111111/app.certified.location/loc2",
              cid: "bafy2",
            },
          ],
        },
      })),
    });
    const keptLoc = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ location: { kind: "saved", uri: ownLoc, name: "Kept", point: null } }),
      { description: false, workScope: false },
    );
    expect(keptLoc.ok).toBe(true);
    const keptLocPatch = mocks.sdkUpdateActivity.mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect("locations" in keptLocPatch).toBe(false);
    mocks.sdkUpdateActivity.mockClear();

    // Title-only edits omit `contributors` when inline rows are unchanged, so
    // >20 stored linked contributor refs do not block unrelated edits.
    const manyForeignLinked = Array.from({ length: 25 }, (_, i) => ({
      contributorIdentity: {
        uri: `at://did:plc:foreign1111111111111111/org.hypercerts.claim.contributorInformation/c${i}`,
        cid: `bafyc${i}`,
      },
    }));
    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: ORG,
      getRecord: vi.fn(async () => ({
        cid: "bafy1",
        value: {
          $type: "org.hypercerts.claim.activity",
          title: "Old",
          shortDescription: "Old summary",
          contributors: manyForeignLinked,
        },
      })),
    });
    const titleOnly = await updateActivity(ORG, "act1", "bafy1", baseDraft(), {
      description: false,
      workScope: false,
    });
    expect(titleOnly.ok).toBe(true);
    const titleOnlyPatch = mocks.sdkUpdateActivity.mock.calls.at(-1)?.[1] as Record<
      string,
      unknown
    >;
    expect("contributors" in titleOnlyPatch).toBe(false);
    mocks.sdkUpdateActivity.mockClear();

    // Changing inline contributors with >20 foreign linked refs is rejected as a
    // field error on `contributors`.
    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: ORG,
      getRecord: vi.fn(async () => ({
        cid: "bafy1",
        value: {
          $type: "org.hypercerts.claim.activity",
          title: "Old",
          shortDescription: "Old summary",
          contributors: manyForeignLinked,
        },
      })),
    });
    const tooMany = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ contributors: [{ identity: "Alice", role: "Lead", share: "1" }] }),
      { description: false, workScope: false },
    );
    expect(tooMany).toMatchObject({
      ok: false,
      fields: { contributors: expect.stringMatching(/too many linked contributor/i) },
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();

    // Up to 20 foreign contributor refs and 50 own-repo extra locations still save.
    const withinLimitLinked = Array.from({ length: 20 }, (_, i) => ({
      contributorIdentity: {
        uri: `at://did:plc:foreign1111111111111111/org.hypercerts.claim.contributorInformation/c${i}`,
        cid: `bafyc${i}`,
      },
    }));
    const fiftyOwnLocations = Array.from({ length: 51 }, (_, i) => ({
      uri: `at://${ORG}/app.certified.location/loc${i}`,
      cid: `bafyl${i}`,
    }));
    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: ORG,
      getRecord: vi.fn(async () => ({
        cid: "bafy1",
        value: {
          $type: "org.hypercerts.claim.activity",
          title: "Old",
          shortDescription: "Old summary",
          contributors: withinLimitLinked,
          locations: fiftyOwnLocations,
        },
      })),
    });
    const withinLimits = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({
        contributors: [{ identity: "Alice", role: "Lead", share: "1" }],
        location: { kind: "new", name: "Nairobi", point: { lat: -1.29, lng: 36.82 } },
      }),
      { description: false, workScope: false },
    );
    expect(withinLimits.ok).toBe(true);
    expect(mocks.sdkUpdateActivity).toHaveBeenCalledTimes(1);
    mocks.sdkUpdateActivity.mockClear();

    // Changing primary location when extra locations include a foreign URI fails.
    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: ORG,
      getRecord: vi.fn(async () => ({
        cid: "bafy1",
        value: {
          $type: "org.hypercerts.claim.activity",
          title: "Old",
          shortDescription: "Old summary",
          locations: [
            { uri: ownLoc, cid: "bafy1" },
            {
              uri: "at://did:plc:foreign1111111111111111/app.certified.location/loc2",
              cid: "bafy2",
            },
          ],
        },
      })),
    });
    const foreignLoc = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ location: { kind: "new", name: "Nairobi", point: { lat: -1.29, lng: 36.82 } } }),
      { description: false, workScope: false },
    );
    expect(foreignLoc).toMatchObject({
      ok: false,
      message: expect.stringMatching(/stored locations/i),
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();

    // Per-user write rate limit rejects excessive saves and deletes before touching PDS/SDK.
    mocks.withinRateLimit.mockResolvedValueOnce(false);
    const rateLimited = await updateActivity(ORG, "act1", "bafy1", baseDraft(), {
      description: false,
      workScope: false,
    });
    expect(rateLimited).toMatchObject({
      ok: false,
      message: expect.stringMatching(/too quickly/i),
    });
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:activity:${USER}`, 30);
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();

    mocks.withinRateLimit.mockResolvedValueOnce(false);
    const deleteLimited = await deleteActivity(ORG, "act1");
    expect(deleteLimited.ok).toBe(false);
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:activity:${USER}`, 30);
    expect(mocks.sdkDeleteActivity).not.toHaveBeenCalled();
  });
});
