import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError } from "@hypercerts-org/sdk/project";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectDraft } from "./project-actions";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  mayPublish: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  createProject: vi.fn(),
  uploadBlob: vi.fn(),
  createLocation: vi.fn(),
  projectIndexed: vi.fn(),
  getIndexedProjectCid: vi.fn(),
  editableRepository: vi.fn(),
  updateProjectRecord: vi.fn(),
  deleteProjectRecord: vi.fn(),
  resolvePublicRecordRef: vi.fn(),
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
  projectIndexed: (...args: unknown[]) => mocks.projectIndexed(...args),
  getIndexedProjectCid: (...args: unknown[]) => mocks.getIndexedProjectCid(...args),
}));
vi.mock("@/lib/hypercerts/writes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/hypercerts/writes")>();
  return {
    WriteError: actual.WriteError,
    editableRepository: (...args: unknown[]) => mocks.editableRepository(...args),
    updateProjectRecord: (...args: unknown[]) => mocks.updateProjectRecord(...args),
    deleteProjectRecord: (...args: unknown[]) => mocks.deleteProjectRecord(...args),
    resolvePublicRecordRef: (...args: unknown[]) => mocks.resolvePublicRecordRef(...args),
  };
});
vi.mock("@hypercerts-org/sdk/project", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/project")>();
  return { ...actual, createProject: (...args: unknown[]) => mocks.createProject(...args) };
});
vi.mock("@hypercerts-org/sdk/blob", () => ({
  uploadBlob: (...args: unknown[]) => mocks.uploadBlob(...args),
}));
vi.mock("@hypercerts-org/sdk/location", () => ({
  createLocation: (...args: unknown[]) => mocks.createLocation(...args),
}));

const { WriteError } = await import("@/lib/hypercerts/writes");
const { deleteProject, publishProject, updateProject } = await import("./project-actions");

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const OTHER = "did:plc:othr11111111111111111111";
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

const baseDraft = (overrides: Partial<ProjectDraft> = {}): ProjectDraft => ({
  title: "Watershed restoration",
  shortDescription: "Restoring highland streams.",
  description: "",
  banner: null,
  activities: [],
  location: null,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.mayPublish.mockResolvedValue(true);
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.createProject.mockResolvedValue({
    uri: `at://${ORG}/org.hypercerts.collection/proj1`,
    cid: "bafyproj",
  });
  mocks.editableRepository.mockResolvedValue({
    did: ORG,
    getRecord: vi.fn(async () => ({ cid: "bafyact1", value: {} })),
  });
  mocks.updateProjectRecord.mockResolvedValue({
    uri: `at://${ORG}/org.hypercerts.collection/proj1`,
    cid: "bafyproj2",
  });
  mocks.deleteProjectRecord.mockResolvedValue(undefined);
});

describe("publishProject", () => {
  it("rejects foreign or malformed activity URIs and empty shortDescription with no activities", async () => {
    const foreign = await publishProject(
      USER,
      baseDraft({
        shortDescription: "",
        activities: [`at://${OTHER}/org.hypercerts.claim.activity/a1`],
      }),
    );
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.fields?.activities).toBeDefined();

    const noDesc = await publishProject(USER, baseDraft({ shortDescription: "", activities: [] }));
    expect(noDesc.ok).toBe(false);
    if (!noDesc.ok) expect(noDesc.fields?.shortDescription).toBeDefined();
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("passes inline newActivities to createProject so no default activity is created", async () => {
    const res = await publishProject(
      ORG,
      baseDraft({
        shortDescription: "",
        activities: [],
        newActivities: [
          { title: "Plant 500 trees", shortDescription: "Community planting along the creek." },
        ],
      }),
    );

    expect(res).toEqual({
      ok: true,
      href: `/${ORG}/project/proj1`,
      indexed: true,
    });
    expect(mocks.createProject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        activities: [
          {
            activity: {
              title: "Plant 500 trees",
              shortDescription: "Community planting along the creek.",
            },
          },
        ],
      }),
      { repo: ORG },
    );

    const badInline = await publishProject(
      ORG,
      baseDraft({
        shortDescription: "",
        newActivities: [{ title: "Hi", shortDescription: "" }],
      }),
    );
    expect(badInline.ok).toBe(false);
    if (!badInline.ok) {
      expect(badInline.fields?.["newActivities[0].title"]).toBeDefined();
      expect(badInline.fields?.["newActivities[0].shortDescription"]).toBeDefined();
    }
  });

  it("publishes via SDK for an organization and expires project, activity, actor, and explore tags", async () => {
    const ownActivity = `at://${ORG}/org.hypercerts.claim.activity/a1`;
    const res = await publishProject(
      ORG,
      baseDraft({
        shortDescription: "",
        activities: [ownActivity],
        location: { kind: "new", name: "Mt Elgon", point: { lat: 1.1, lng: 34.5 } },
      }),
    );

    expect(res).toEqual({
      ok: true,
      href: `/${ORG}/project/proj1`,
      indexed: true,
    });
    expect(mocks.mayPublish).toHaveBeenCalledWith(FAKE_SESSION, ORG);
    expect(mocks.createProject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        title: "Watershed restoration",
        activities: [{ activity: { uri: ownActivity } }],
      }),
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `project:at://${ORG}/org.hypercerts.collection/proj1`,
      `projects:${ORG}`,
      `activities:${ORG}`,
      `feed:${ORG}`,
      "explore",
      `locations:${ORG}`,
    ]);
  });

  it("maps forbidden and unknown SDK failures cleanly", async () => {
    mocks.mayPublish.mockResolvedValueOnce(false);
    const forbidden = await publishProject(ORG, baseDraft());
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.message).toContain("member");

    mocks.createProject.mockRejectedValueOnce(new WriteOutcomeUnknownError("createProject", []));
    const unknown = await publishProject(USER, baseDraft());
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.message).toContain("couldn't confirm");
  });
});

describe("updateProject & deleteProject", () => {
  it("resolves chosen activity CIDs from PDS and updates a project with CAS", async () => {
    const ownActivity = `at://${ORG}/org.hypercerts.claim.activity/a1`;
    const res = await updateProject(
      ORG,
      "proj1",
      "bafy1",
      baseDraft({
        shortDescription: "",
        activities: [ownActivity],
        banner: { kept: "https://cdn.bsky.app/banner.jpg" },
      }),
      true,
    );

    expect(res).toEqual({ ok: true, href: `/${ORG}/project/proj1`, indexed: true });
    expect(mocks.updateProjectRecord).toHaveBeenCalledWith(
      expect.objectContaining({ did: ORG }),
      "proj1",
      "bafy1",
      expect.objectContaining({
        title: "Watershed restoration",
        activities: [{ uri: ownActivity, cid: "bafyact1" }],
      }),
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(
      `project:at://${ORG}/org.hypercerts.collection/proj1`,
    );
  });

  it("reports missing activity and CAS conflict errors cleanly on updateProject", async () => {
    mocks.editableRepository.mockResolvedValueOnce({
      did: ORG,
      getRecord: vi.fn(async () => null),
    });
    const missing = await updateProject(
      ORG,
      "proj1",
      "bafy1",
      baseDraft({ activities: [`at://${ORG}/org.hypercerts.claim.activity/gone`] }),
      false,
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.fields?.activities).toBeDefined();

    mocks.updateProjectRecord.mockRejectedValueOnce(new WriteError("conflict", "stale"));
    const conflict = await updateProject(ORG, "proj1", "bafy1", baseDraft(), false);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.message).toContain("changed somewhere else");
  });

  it("deletes a project and expires project, feed, and explore tags", async () => {
    const res = await deleteProject(ORG, "proj1");
    expect(res).toEqual({ ok: true, href: `/${ORG}/workspace/projects`, indexed: true });
    expect(mocks.deleteProjectRecord).toHaveBeenCalledWith(
      expect.objectContaining({ did: ORG }),
      "proj1",
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`projects:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(
      `project:at://${ORG}/org.hypercerts.collection/proj1`,
    );
  });
});
