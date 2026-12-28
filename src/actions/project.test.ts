import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  RecordResolutionError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tooFast } from "@/server/hypercerts/write/write-messages";
import type { ProjectDraft } from "./project";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  mayPublish: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  canEdit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  createProject: vi.fn(),
  sdkUpdateProject: vi.fn(),
  sdkDeleteProject: vi.fn(),
  projectIndexed: vi.fn(),
  getIndexedProjectCid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  withinRateLimit: vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => true),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/valkey", () => ({
  withinRateLimit: (...args: unknown[]) => mocks.withinRateLimit(...args),
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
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
  projectIndexed: (...args: unknown[]) => mocks.projectIndexed(...args),
  getIndexedProjectCid: (...args: unknown[]) => mocks.getIndexedProjectCid(...args),
}));
vi.mock("@/server/external/identity", () => ({ safeFetch: fetch }));
vi.mock("@/server/hypercerts/write/latest-commit", () => ({
  latestCommit: async () => "bafycommit",
}));
vi.mock("@hypercerts-org/sdk/project", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/project")>();
  return {
    ...actual,
    createProject: (...args: unknown[]) => mocks.createProject(...args),
    updateProject: (...args: unknown[]) => mocks.sdkUpdateProject(...args),
    deleteProject: (...args: unknown[]) => mocks.sdkDeleteProject(...args),
  };
});

const { deleteProject, publishProject, updateProject, uploadProjectDocumentImage } = await import(
  "./project"
);

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const OTHER = "did:plc:othr11111111111111111111";
const PROJ_URI = `at://${ORG}/org.hypercerts.collection/proj1`;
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
  mocks.withinRateLimit.mockResolvedValue(true);
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.mayPublish.mockResolvedValue(true);
  mocks.canEdit.mockResolvedValue(true);
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.createProject.mockResolvedValue({ uri: PROJ_URI, cid: "bafyproj" });
  mocks.sdkUpdateProject.mockResolvedValue({ uri: PROJ_URI, cid: "bafyproj2" });
  mocks.sdkDeleteProject.mockResolvedValue(undefined);
});

describe("publishProject", () => {
  it("refuses malformed arguments from the browser before calling auth", async () => {
    for (const draft of [
      baseDraft({ description: { blocks: "x" } as never }),
      baseDraft({ activities: [1] as never }),
      baseDraft({ avatar: "x" as never }),
    ]) {
      expect(await publishProject(USER, draft)).toEqual({
        ok: false,
        message: "The project couldn't be published as entered.",
        fields: undefined,
      });
    }
    expect(await updateProject(USER, "p1", "", baseDraft(), false)).toEqual({
      ok: false,
      message: "The changes couldn't be saved as entered.",
    });
    expect(await uploadProjectDocumentImage(USER, "x" as never)).toEqual({
      ok: false,
      message: "Invalid image upload.",
    });
    expect(await deleteProject(USER, "..")).toEqual({
      ok: false,
      message: "This project couldn't be deleted.",
    });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  // The browser names a file's type; only the bytes say what it is.
  it("stores an uploaded banner as the type its bytes show, and refuses one that is no image", async () => {
    const notImage = new Blob(["<svg onload=alert(1)>"], { type: "image/png" });
    const refused = await publishProject(USER, baseDraft({ banner: notImage }));
    expect(refused).toMatchObject({
      ok: false,
      fields: { banner: "Use a JPEG, PNG or WebP image." },
    });
    expect(mocks.createProject).not.toHaveBeenCalled();

    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: "image/png" });
    await publishProject(USER, baseDraft({ banner: jpeg }));
    const stored = mocks.createProject.mock.calls[0][1].banner;
    expect(stored).toBeInstanceOf(Blob);
    expect(stored.type).toBe("image/jpeg");
    expect("activities" in mocks.createProject.mock.calls[0][1]).toBe(false);
  });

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
  it("updates a project via SDK with CAS and expires project tags", async () => {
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
    expect(mocks.sdkUpdateProject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        project: { uri: PROJ_URI, cid: "bafy1" },
        title: "Watershed restoration",
        shortDescription: null,
        activities: [{ activity: { uri: ownActivity } }],
      }),
      { repo: ORG, swapCommit: "bafycommit" },
    );
    const patchArg = mocks.sdkUpdateProject.mock.calls[0]?.[1] as Record<string, unknown>;
    expect("description" in patchArg).toBe(false);
    expect("banner" in patchArg).toBe(false);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${PROJ_URI}`);
  });

  it("reports missing activity and CAS conflict errors cleanly on updateProject", async () => {
    const missingUri = `at://${ORG}/org.hypercerts.claim.activity/gone`;
    mocks.sdkUpdateProject.mockRejectedValueOnce(
      new RecordResolutionError("not found", { target: missingUri, reason: "not_found" }),
    );
    const missing = await updateProject(
      ORG,
      "proj1",
      "bafy1",
      baseDraft({ activities: [missingUri] }),
      false,
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.fields?.activities).toBeDefined();

    mocks.sdkUpdateProject.mockRejectedValueOnce(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
    );
    const conflict = await updateProject(ORG, "proj1", "bafy1", baseDraft(), false);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.message).toContain("changed somewhere else");
  });

  it("deletes a project via SDK and expires project, feed, and explore tags", async () => {
    const res = await deleteProject(ORG, "proj1");
    expect(res).toEqual({ ok: true, href: `/${ORG}/workspace/projects`, indexed: true });
    expect(mocks.sdkDeleteProject).toHaveBeenCalledWith(
      expect.anything(),
      { project: { uri: PROJ_URI } },
      { repo: ORG },
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`projects:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${PROJ_URI}`);
  });

  it("caps activity fan-out at 200, deduplicates activity URIs on publish, and enforces per-user rate limits (#341)", async () => {
    const tooMany = Array.from(
      { length: 201 },
      (_, i) => `at://${USER}/org.hypercerts.claim.activity/a${i}`,
    );
    expect((await publishProject(USER, baseDraft({ activities: tooMany }))).ok).toBe(false);
    expect(mocks.createProject).not.toHaveBeenCalled();

    const dup = `at://${USER}/org.hypercerts.claim.activity/dup1`;
    expect((await publishProject(USER, baseDraft({ activities: [dup, dup] }))).ok).toBe(true);
    expect(mocks.createProject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ activities: [{ activity: { uri: dup } }] }),
      undefined,
    );

    mocks.withinRateLimit.mockResolvedValueOnce(false);
    const limited = await publishProject(USER, baseDraft());
    expect(limited).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:project:${USER}`, 30);
    expect(mocks.createProject).toHaveBeenCalledTimes(1);

    mocks.withinRateLimit.mockResolvedValueOnce(false);
    const pngFile = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      "a.png",
      {
        type: "image/png",
      },
    );
    expect(await uploadProjectDocumentImage(USER, pngFile)).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:project:${USER}`, 30);

    mocks.withinRateLimit.mockResolvedValueOnce(false);
    expect(await deleteProject(ORG, "proj1")).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:project:${USER}`, 30);
    expect(mocks.sdkDeleteProject).not.toHaveBeenCalled();
  });
});
