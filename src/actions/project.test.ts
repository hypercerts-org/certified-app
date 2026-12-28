import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  RecordResolutionError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(async () => 1),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/valkey", () => ({
  countInWindow: (...args: unknown[]) => mocks.countInWindow(...args),
  StoreUnavailableError: class StoreUnavailableError extends Error {},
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
const PROJ_URI = `at://${ORG}/org.hypercerts.collection/proj1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

const baseDraft = (overrides: Partial<ProjectDraft> = {}): ProjectDraft => ({
  title: "Watershed restoration",
  shortDescription: "Restoring highland streams.",
  description: "",
  banner: null,
  location: null,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.countInWindow.mockResolvedValue(1);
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
      baseDraft({ avatar: "x" as never }),
    ]) {
      expect(await publishProject(USER, draft)).toEqual({
        ok: false,
        message: "The project couldn't be published as entered.",
        fields: undefined,
      });
    }
    expect(await updateProject(PROJ_URI, "", baseDraft(), false)).toEqual({
      ok: false,
      message: "The changes couldn't be saved as entered.",
    });
    expect(await uploadProjectDocumentImage(USER, "x" as never)).toEqual({
      ok: false,
      message: "Invalid image upload.",
    });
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

  it("needs a short description for a new project, whose first activity is made from it", async () => {
    const res = await publishProject(USER, baseDraft({ shortDescription: "" }));
    expect(res).toMatchObject({ ok: false, fields: { shortDescription: expect.any(String) } });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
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
    expect("description" in patchArg).toBe(false);
    expect("banner" in patchArg).toBe(false);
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
    mocks.countInWindow.mockResolvedValueOnce(31);
    const limited = await publishProject(USER, baseDraft());
    expect(limited.ok).toBe(false);
    expect(mocks.createProject).not.toHaveBeenCalled();
  });
});
