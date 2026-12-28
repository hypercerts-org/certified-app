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
vi.mock("@/server/http/rate-limit", () => ({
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

const { deleteProject, publishProject, updateProject, uploadDocumentImage } = await import(
  "./project"
);

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const PROJ_URI = `at://${ORG}/org.hypercerts.collection/proj1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

const baseDraft = (overrides: Partial<ProjectDraft> = {}): ProjectDraft => ({
  title: "Watershed restoration",
  shortDescription: "Restoring highland streams.",
  description: "",
  avatar: null,
  banner: null,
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
      baseDraft({ location: "x" as never }),
      baseDraft({ location: { kind: "new", name: "Nowhere", point: { lat: 91, lng: 0 } } }),
      baseDraft({ avatar: "x" as never }),
      baseDraft({ description: { blocks: Array(201).fill({ block: { $type: "x" } }) } }),
    ]) {
      expect(await publishProject(USER, draft)).toEqual({
        ok: false,
        message: "The project couldn't be published as entered.",
      });
    }
    expect(await updateProject(PROJ_URI, "", baseDraft(), false)).toEqual({
      ok: false,
      message: "The changes couldn't be saved as entered.",
    });
    // A description that holds a bigger image couldn't be published.
    for (const file of ["x", new Blob([new Uint8Array(1_000_001)])]) {
      expect(await uploadDocumentImage(USER, file as never)).toEqual({
        ok: false,
        message: "Embedded images must be 1 MB or smaller.",
      });
    }
    // Another collection's record, a handle for the account, and no record key.
    for (const uri of [
      `at://${ORG}/org.hypercerts.claim.activity/a1`,
      "at://alice.example.com/org.hypercerts.collection/proj1",
      `at://${ORG}/org.hypercerts.collection/..`,
    ]) {
      expect(await deleteProject(uri)).toEqual({
        ok: false,
        message: "This project couldn't be deleted.",
      });
      expect(await updateProject(uri, "bafy1", baseDraft(), false)).toMatchObject({ ok: false });
    }
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("leaves the record's own rules to the SDK, and says when it refuses", async () => {
    mocks.createProject.mockRejectedValueOnce(new TypeError("createProject: invalid input"));
    expect(await publishProject(USER, baseDraft({ shortDescription: " " }))).toEqual({
      ok: false,
      message: "The project couldn't be published as entered.",
    });
    // Left out, not cleared: a new project has nothing to clear, and the SDK refuses null.
    expect(mocks.createProject.mock.calls[0][1]).toEqual({ title: "Watershed restoration" });
  });

  it("publishes via SDK for an organization and expires project, activity, actor, and explore tags", async () => {
    const res = await publishProject(
      ORG,
      baseDraft({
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
        shortDescription: "Restoring highland streams.",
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
    const res = await updateProject(
      PROJ_URI,
      "bafy1",
      baseDraft({
        shortDescription: "",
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
      }),
      { repo: ORG, swapCommit: "bafycommit" },
    );
    const patchArg = mocks.sdkUpdateProject.mock.calls[0]?.[1] as Record<string, unknown>;
    // Kept as stored, while the avatar taken away is cleared.
    expect(patchArg.description).toBeUndefined();
    expect(patchArg.banner).toBeUndefined();
    expect(patchArg.avatar).toBeNull();
    // Left out, so the project keeps the activities it has, other accounts' too.
    expect("activities" in patchArg).toBe(false);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${PROJ_URI}`);
  });

  it("reports a missing project and CAS conflict errors cleanly on updateProject", async () => {
    mocks.sdkUpdateProject.mockRejectedValueOnce(
      new RecordResolutionError("not found", { target: PROJ_URI, reason: "not_found" }),
    );
    const missing = await updateProject(PROJ_URI, "bafy1", baseDraft(), false);
    expect(missing).toEqual({ ok: false, message: "This project no longer exists." });

    mocks.sdkUpdateProject.mockRejectedValueOnce(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
    );
    const conflict = await updateProject(PROJ_URI, "bafy1", baseDraft(), false);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.message).toContain("changed somewhere else");
  });

  it("deletes a project via SDK and expires project, feed, and explore tags", async () => {
    const res = await deleteProject(PROJ_URI);
    expect(res).toEqual({ ok: true, href: `/${ORG}/workspace/projects`, indexed: true });
    expect(mocks.sdkDeleteProject).toHaveBeenCalledWith(
      expect.anything(),
      { project: { uri: PROJ_URI } },
      { repo: ORG },
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`projects:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${PROJ_URI}`);
  });

  it("enforces per-user rate limits (#341)", async () => {
    mocks.withinRateLimit.mockResolvedValueOnce(false);
    expect(await publishProject(USER, baseDraft())).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:project:${USER}`, 30);
    expect(mocks.createProject).not.toHaveBeenCalled();

    mocks.withinRateLimit.mockResolvedValueOnce(false);
    expect(
      await uploadDocumentImage(USER, new File(["png"], "a.png", { type: "image/png" })),
    ).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:image:${USER}`, 120);

    mocks.withinRateLimit.mockResolvedValueOnce(false);
    expect(await deleteProject(PROJ_URI)).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:project:${USER}`, 30);
    expect(mocks.sdkDeleteProject).not.toHaveBeenCalled();
  });
});
