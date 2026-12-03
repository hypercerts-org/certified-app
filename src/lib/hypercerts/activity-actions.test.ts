import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError } from "@hypercerts-org/sdk/activity";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityDraft } from "./activity-actions";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  mayPublish: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  createActivity: vi.fn(),
  addActivityToProject: vi.fn(),
  uploadBlob: vi.fn(),
  createLocation: vi.fn(),
  activityIndexed: vi.fn(),
  getIndexedActivityCid: vi.fn(),
  getProjectsWith: vi.fn(),
  editableRepository: vi.fn(),
  updateActivityRecord: vi.fn(),
  deleteActivityRecord: vi.fn(),
  resolvePublicRecordRef: vi.fn(),
  getDid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/lib/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/lib/cgs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cgs")>()),
  isMember: (...args: unknown[]) => mocks.mayPublish(...args),
}));
vi.mock("@/lib/hypercerts/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/lib/hypercerts/queries", () => ({
  activityIndexed: (...args: unknown[]) => mocks.activityIndexed(...args),
  getIndexedActivityCid: (...args: unknown[]) => mocks.getIndexedActivityCid(...args),
  getProjectsWith: (...args: unknown[]) => mocks.getProjectsWith(...args),
}));
vi.mock("@/lib/hypercerts/writes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/hypercerts/writes")>();
  return {
    WriteError: actual.WriteError,
    editableRepository: (...args: unknown[]) => mocks.editableRepository(...args),
    updateActivityRecord: (...args: unknown[]) => mocks.updateActivityRecord(...args),
    deleteActivityRecord: (...args: unknown[]) => mocks.deleteActivityRecord(...args),
    resolvePublicRecordRef: (...args: unknown[]) => mocks.resolvePublicRecordRef(...args),
  };
});
vi.mock("@/lib/identity", () => ({
  getDid: (...args: unknown[]) => mocks.getDid(...args),
}));
vi.mock("@/lib/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/activity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/activity")>();
  return { ...actual, createActivity: (...args: unknown[]) => mocks.createActivity(...args) };
});
vi.mock("@hypercerts-org/sdk/blob", () => ({
  uploadBlob: (...args: unknown[]) => mocks.uploadBlob(...args),
}));
vi.mock("@hypercerts-org/sdk/location", () => ({
  createLocation: (...args: unknown[]) => mocks.createLocation(...args),
}));
vi.mock("@hypercerts-org/sdk/project", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/project")>();
  return {
    ...actual,
    addActivityToProject: (...args: unknown[]) => mocks.addActivityToProject(...args),
  };
});

const { WriteError } = await import("@/lib/hypercerts/writes");
const { deleteActivity, publishActivity, updateActivity } = await import("./activity-actions");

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
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.mayPublish.mockResolvedValue(true);
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.getDid.mockResolvedValue(ALICE);
  mocks.createActivity.mockResolvedValue({
    uri: `at://${ORG}/org.hypercerts.claim.activity/act1`,
    cid: "bafyact",
  });
  mocks.editableRepository.mockResolvedValue({ did: ORG });
  mocks.getProjectsWith.mockResolvedValue([]);
  mocks.updateActivityRecord.mockResolvedValue({
    uri: `at://${ORG}/org.hypercerts.claim.activity/act1`,
    cid: "bafyact2",
  });
  mocks.deleteActivityRecord.mockResolvedValue(undefined);
});

describe("publishActivity", () => {
  it("validates dates and required fields before calling auth or SDK", async () => {
    const bad = await publishActivity(
      USER,
      baseDraft({ title: " ", startDate: "2026-05-10", endDate: "2026-05-01" }),
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.fields?.title).toBeDefined();
      expect(bad.fields?.endDate).toBeDefined();
    }
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("publishes via SDK for an organization, resolves handles, and expires location tag for new locations", async () => {
    const res = await publishActivity(
      ORG,
      baseDraft({
        contributors: [{ identity: "@alice.bsky.social", role: "Lead", share: "1" }],
        location: { kind: "new", name: "Kitale", point: { lat: 1.02, lng: 35.0 } },
      }),
    );

    expect(res).toEqual({
      ok: true,
      href: `/${ORG}/activity/act1`,
      indexed: true,
    });
    expect(mocks.mayPublish).toHaveBeenCalledWith(FAKE_SESSION, ORG);
    expect(mocks.createActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        title: "Tree planting",
        contributors: [{ identity: { inline: ALICE }, details: { inline: "Lead" }, weight: "1" }],
      }),
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `activities:${ORG}`,
      `feed:${ORG}`,
      "explore",
      `locations:${ORG}`,
    ]);
  });

  it("attaches a new activity to the chosen project atomically and rejects foreign project URIs", async () => {
    const projectUri = `at://${ORG}/org.hypercerts.collection/proj1`;
    mocks.addActivityToProject.mockResolvedValueOnce({
      uri: projectUri,
      cid: "bafyproj2",
      activity: { uri: `at://${ORG}/org.hypercerts.claim.activity/act2`, cid: "bafyact2" },
    });

    const foreign = await publishActivity(
      ORG,
      baseDraft({ projectUri: `at://${ALICE}/org.hypercerts.collection/proj1` }),
    );
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.fields?.projectUri).toBeDefined();
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();

    const res = await publishActivity(ORG, baseDraft({ projectUri }));
    expect(res).toEqual({
      ok: true,
      href: `/${ORG}/activity/act2`,
      indexed: true,
    });
    expect(mocks.createActivity).not.toHaveBeenCalled();
    expect(mocks.addActivityToProject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        project: { uri: projectUri },
        activity: expect.objectContaining({ title: "Tree planting" }),
      }),
      { repo: ORG },
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${projectUri}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`projects:${ORG}`);
  });

  it("returns field error for unresolvable contributor handle and maps forbidden/unknown failures", async () => {
    mocks.getDid.mockResolvedValueOnce(null);
    const missing = await publishActivity(
      USER,
      baseDraft({ contributors: [{ identity: "missing.example.com", role: "", share: "" }] }),
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.fields?.["contributors[0].identity"]).toContain("No account");

    mocks.mayPublish.mockResolvedValueOnce(false);
    const forbidden = await publishActivity(ORG, baseDraft());
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.message).toContain("member");

    mocks.createActivity.mockRejectedValueOnce(new WriteOutcomeUnknownError("createActivity", []));
    const unknown = await publishActivity(USER, baseDraft());
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.message).toContain("couldn't confirm");
  });
});

describe("updateActivity & deleteActivity", () => {
  const PROJ_URI = `at://${ORG}/org.hypercerts.collection/proj1`;

  it("enforces editableRepository authorization and reports CAS conflicts on updateActivity", async () => {
    mocks.editableRepository.mockResolvedValueOnce(null);
    const forbidden = await updateActivity(ORG, "act1", "bafy1", baseDraft(), {
      description: false,
      workScope: false,
    });
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.message).toContain("admins and owners");
    expect(mocks.updateActivityRecord).not.toHaveBeenCalled();

    mocks.updateActivityRecord.mockRejectedValueOnce(new WriteError("conflict", "stale"));
    const conflict = await updateActivity(ORG, "act1", "bafy1", baseDraft(), {
      description: false,
      workScope: false,
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.message).toContain("changed somewhere else");
  });

  it("updates an activity, skips kept fields, and expires containing project tags", async () => {
    mocks.getProjectsWith.mockResolvedValueOnce([{ uri: PROJ_URI }]);
    const res = await updateActivity(
      ORG,
      "act1",
      "bafy1",
      baseDraft({ image: { kept: "https://cdn.bsky.app/existing.jpg" } }),
      { description: true, workScope: true },
    );

    expect(res).toEqual({ ok: true, href: `/${ORG}/activity/act1`, indexed: true });
    expect(mocks.updateActivityRecord).toHaveBeenCalledWith(
      { did: ORG },
      "act1",
      "bafy1",
      expect.not.objectContaining({
        description: expect.anything(),
        workScope: expect.anything(),
      }),
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${PROJ_URI}`);
  });

  it("deletes an activity and expires activity, feed, explore, and containing project tags", async () => {
    mocks.getProjectsWith.mockResolvedValueOnce([{ uri: PROJ_URI }]);
    const res = await deleteActivity(ORG, "act1");
    expect(res).toEqual({
      ok: true,
      href: `/${ORG}/workspace/projects`,
      indexed: true,
    });
    expect(mocks.deleteActivityRecord).toHaveBeenCalledWith({ did: ORG }, "act1");
    expect(mocks.updateTag).toHaveBeenCalledWith(`activities:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${PROJ_URI}`);
  });
});
