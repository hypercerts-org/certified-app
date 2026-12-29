import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  RecordResolutionError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readActivityDraft } from "@/server/hypercerts/write/record-drafts";
import { tooFast } from "@/server/hypercerts/write/write-messages";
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
vi.mock("@/server/hypercerts/write/repo-reads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/repo-reads")>()),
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

const update = (draft: ActivityDraft, kept = KEPT_NONE) =>
  updateActivity(ACT_URI, "bafy1", draft, kept);
/** The change the SDK was asked to make. */
const patch = () => mocks.sdkUpdateActivity.mock.calls[0]?.[1] as Record<string, unknown>;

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

describe("updateActivity input", () => {
  it.each([
    ["a date that isn't a day", ACT_URI, "bafy1", baseDraft({ startDate: "1 March" }), KEPT_NONE],
    [
      "a contributor without a share",
      ACT_URI,
      "bafy1",
      baseDraft({ contributors: [{ identity: "x", role: "y" } as never] }),
      KEPT_NONE,
    ],
    [
      "a missing location",
      ACT_URI,
      "bafy1",
      { ...baseDraft(), location: undefined } as never,
      KEPT_NONE,
    ],
    ["an empty CID", ACT_URI, "", baseDraft(), KEPT_NONE],
    ["missing kept flags", ACT_URI, "bafy1", baseDraft(), {} as never],
    ["another collection's URI", PROJ_URI, "bafy1", baseDraft(), KEPT_NONE],
  ])("refuses %s before reading the session", async (_, uri, cid, draft, kept) => {
    expect(await updateActivity(uri, cid, draft, kept)).toEqual({
      ok: false,
      message: "The changes couldn't be saved as entered.",
    });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("resolves contributor handles to DIDs before writing", async () => {
    const res = await update(
      baseDraft({ contributors: [{ identity: "@alice.bsky.social", role: "Lead", share: "1" }] }),
    );
    expect(res.ok).toBe(true);
    expect(mocks.getDid).toHaveBeenCalledWith("alice.bsky.social");
    expect(patch().contributors).toEqual([
      { identity: { inline: ALICE }, details: { inline: "Lead" }, weight: "1" },
    ]);
  });

  it("reports a field error when a contributor handle resolves to no account", async () => {
    mocks.getDid.mockResolvedValueOnce(null);
    const res = await update(
      baseDraft({ contributors: [{ identity: "missing.example.com", role: "", share: "" }] }),
    );
    expect(res).toMatchObject({
      ok: false,
      fields: { "contributors[0].identity": expect.stringContaining("No account") },
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();
  });
});

describe("updateActivity field preservation and reference caps", () => {
  it.each([false, true])(
    "keeps a stored image until explicitly removed (preview enabled: %s)",
    async (enabled) => {
      vi.stubEnv("IMAGE_PROXY_SECRET", enabled ? "fixture-for-signed-previews" : "");
      const image = { $type: "org.hypercerts.defs#uri", uri: "https://example.org/stored.jpg" };
      const repo = storedActivity({ image });
      mocks.readRepositoryFor.mockResolvedValue(repo);
      const edit = await readActivityDraft(
        { ...repo, did: ORG, listRecords: async () => ({ records: [] }) },
        "act1",
      );
      if (!edit) throw new Error("Missing activity");
      expect(edit.initial.image).toEqual({
        kept: enabled ? expect.stringMatching(/^\/api\/image\?/) : null,
      });
      expect((await update({ ...edit.initial, title: "New" }, edit.kept)).ok).toBe(true);
      expect(patch().image).toBeUndefined();
      mocks.sdkUpdateActivity.mockClear();
      expect((await update({ ...edit.initial, image: null }, edit.kept)).ok).toBe(true);
      expect(patch().image).toBeNull();
    },
  );

  // The CID the form read guards the write: without it, a save would overwrite
  // a change made somewhere else since.
  it("writes the form's values over the version the form read, and clears emptied fields", async () => {
    const image = new Blob(["picture"], { type: "image/png" });
    await updateActivity(
      ACT_URI,
      "bafyread",
      baseDraft({ title: " Tree planting ", workScope: " ", image }),
      KEPT_NONE,
    );
    expect(mocks.sdkUpdateActivity).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      {
        activity: { uri: ACT_URI, cid: "bafyread" },
        title: "Tree planting",
        shortDescription: "Planted 500 native trees.",
        description: null,
        workScope: null,
        startDate: "2026-03-01T12:34:56Z",
        endDate: "2026-03-10T00:00:00Z",
        image,
      },
      { repo: ORG, swapCommit: "bafycommit" },
    );
  });

  it("skips kept fields and expires the activity's and its projects' pages", async () => {
    mocks.getProjectsWith.mockResolvedValueOnce([{ uri: PROJ_URI }]);
    const res = await update(baseDraft({ image: { kept: "https://cdn.bsky.app/existing.jpg" } }), {
      description: true,
      workScope: true,
    });

    expect(res).toEqual({ ok: true, href: `/${ORG}/activity/act1`, indexed: true });
    expect(patch()).toMatchObject({
      description: undefined,
      workScope: undefined,
      image: undefined,
    });
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `activities:${ORG}`,
      `feed:${ORG}`,
      "explore",
      `project:${PROJ_URI}`,
    ]);
  });

  it("leaves locations alone when the primary one is unchanged, even with foreign extra locations", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce(
      storedActivity({
        locations: [
          { uri: OWN_LOC, cid: "bafy1" },
          { uri: FOREIGN_LOC, cid: "bafy2" },
        ],
      }),
    );
    const res = await update(
      baseDraft({ location: { kind: "saved", uri: OWN_LOC, name: "Kept", point: null } }),
    );
    expect(res.ok).toBe(true);
    expect(patch().locations).toBeUndefined();
  });

  it("leaves contributors alone when inline rows are unchanged, even with >20 foreign linked refs", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce(
      storedActivity({ contributors: linkedContributors(25) }),
    );
    expect((await update(baseDraft())).ok).toBe(true);
    expect(patch().contributors).toBeUndefined();
  });

  it("rejects changing contributors when more than 20 foreign linked contributor refs are stored", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce(
      storedActivity({ contributors: linkedContributors(21) }),
    );
    const res = await update(
      baseDraft({ contributors: [{ identity: "Alice", role: "Lead", share: "1" }] }),
    );
    expect(res).toMatchObject({
      ok: false,
      fields: { contributors: expect.stringMatching(/too many linked contributor/i) },
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();
  });

  it("allows changing contributors and primary location at the 20 foreign-contributor and 50 own-location caps", async () => {
    const locations = Array.from({ length: 51 }, (_, i) => ({
      uri: `at://${ORG}/app.certified.location/loc${i}`,
      cid: `bafyl${i}`,
    }));
    mocks.readRepositoryFor.mockResolvedValueOnce(
      storedActivity({ contributors: linkedContributors(20), locations }),
    );
    const res = await update(
      baseDraft({
        contributors: [{ identity: "Alice", role: "Lead", share: "1" }],
        location: { kind: "new", name: "Nairobi", point: { lat: -1.29, lng: 36.82 } },
      }),
    );
    expect(res.ok).toBe(true);
    // The new row and place, then every linked one that was stored.
    expect(patch().contributors).toHaveLength(21);
    expect(patch().locations).toHaveLength(51);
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
    const res = await update(
      baseDraft({ location: { kind: "new", name: "Nairobi", point: { lat: -1.29, lng: 36.82 } } }),
    );
    expect(res).toMatchObject({
      ok: false,
      message: expect.stringMatching(/stored locations/i),
    });
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();
  });
});

describe("updateActivity failures", () => {
  it("reports a stale CID as changed somewhere else", async () => {
    mocks.sdkUpdateActivity.mockRejectedValueOnce(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
    );
    expect(await update(baseDraft())).toMatchObject({
      ok: false,
      message: expect.stringContaining("changed somewhere else"),
    });
  });

  it("names the location field when the saved location is gone", async () => {
    mocks.sdkUpdateActivity.mockRejectedValueOnce(
      new RecordResolutionError("missing", { target: OWN_LOC, reason: "not_found" }),
    );
    expect(
      await update(
        baseDraft({ location: { kind: "saved", uri: OWN_LOC, name: "Site", point: null } }),
      ),
    ).toMatchObject({
      ok: false,
      fields: { location: expect.stringContaining("saved location") },
    });
  });

  it("reports a lost connection as unconfirmed, without retrying", async () => {
    mocks.sdkUpdateActivity.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    expect(await update(baseDraft())).toMatchObject({
      ok: false,
      message: expect.stringMatching(/couldn't confirm/i),
    });
    expect(mocks.sdkUpdateActivity).toHaveBeenCalledTimes(1);
  });
});

describe("deleteActivity", () => {
  it("refuses another collection's URI before reading the session", async () => {
    expect(await deleteActivity(PROJ_URI)).toEqual({
      ok: false,
      message: "This activity couldn't be deleted.",
    });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("deletes an activity and expires its own, feed, explore, and containing-project tags", async () => {
    mocks.getProjectsWith.mockResolvedValueOnce([{ uri: PROJ_URI }]);
    const res = await deleteActivity(ACT_URI);

    expect(res).toEqual({
      ok: true,
      href: `/${ORG}/workspace/projects/activities`,
      indexed: true,
    });
    expect(mocks.sdkDeleteActivity).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { activity: { uri: ACT_URI } },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `activities:${ORG}`,
      `feed:${ORG}`,
      "explore",
      `context:${ACT_URI}`,
      `likes:${ACT_URI}`,
      `project:${PROJ_URI}`,
    ]);
  });

  it("reports a lost connection as unconfirmed, without retrying", async () => {
    mocks.sdkDeleteActivity.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    expect(await deleteActivity(ACT_URI)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/couldn't confirm/i),
    });
    expect(mocks.sdkDeleteActivity).toHaveBeenCalledTimes(1);
  });
});

describe("rate limit", () => {
  it.each([
    ["updateActivity", () => update(baseDraft())],
    ["deleteActivity", () => deleteActivity(ACT_URI)],
  ])("lets %s write 30 times a minute, then refuses before reading or writing", async (_, act) => {
    mocks.countInWindow.mockResolvedValue(30);
    expect(await act()).toMatchObject({ ok: true });
    expect(mocks.countInWindow).toHaveBeenCalledExactlyOnceWith(`write:activity:${USER}`, 60, 1);

    mocks.readRepositoryFor.mockClear();
    mocks.sdkUpdateActivity.mockClear();
    mocks.sdkDeleteActivity.mockClear();
    mocks.countInWindow.mockResolvedValue(31);
    expect(await act()).toEqual(tooFast());
    expect(mocks.readRepositoryFor).not.toHaveBeenCalled();
    expect(mocks.sdkUpdateActivity).not.toHaveBeenCalled();
    expect(mocks.sdkDeleteActivity).not.toHaveBeenCalled();
  });
});
