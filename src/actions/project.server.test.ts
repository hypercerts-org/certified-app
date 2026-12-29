import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  RecordResolutionError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readProjectDraft } from "@/server/hypercerts/write/record-drafts";
import { tooFast } from "@/server/hypercerts/write/write-messages";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  canEdit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkContext: vi.fn(),
  latestCommit: vi.fn<(...args: unknown[]) => Promise<string>>(),
  createProject: vi.fn(),
  sdkUpdateProject: vi.fn(),
  sdkDeleteProject: vi.fn(),
  uploadBlob: vi.fn(),
  projectIndexed: vi.fn(),
  getIndexedProjectCid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
}));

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
  isMember: (...args: unknown[]) => mocks.isMember(...args),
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
  projectIndexed: (...args: unknown[]) => mocks.projectIndexed(...args),
  getIndexedProjectCid: (...args: unknown[]) => mocks.getIndexedProjectCid(...args),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/blob", () => ({
  uploadBlob: (...args: unknown[]) => mocks.uploadBlob(...args),
}));
vi.mock("@hypercerts-org/sdk/project", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/project")>()),
  createProject: (...args: unknown[]) => mocks.createProject(...args),
  updateProject: (...args: unknown[]) => mocks.sdkUpdateProject(...args),
  deleteProject: (...args: unknown[]) => mocks.sdkDeleteProject(...args),
}));

import {
  deleteProject,
  type ProjectDraft,
  publishProject,
  updateProject,
  uploadDocumentImage,
} from "./project";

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
  vi.resetAllMocks();
  mocks.countInWindow.mockResolvedValue(1);
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.canEdit.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
  mocks.latestCommit.mockResolvedValue("bafycommit");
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
    expect(mocks.createProject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        title: "Watershed restoration",
        shortDescription: "Restoring highland streams.",
        location: expect.objectContaining({
          name: "Mt Elgon",
          location: { string: "1.1, 34.5" },
        }),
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

  it("surfaces WriteOutcomeUnknownError as an unconfirmed outcome", async () => {
    mocks.createProject.mockRejectedValueOnce(new WriteOutcomeUnknownError("createProject", []));
    expect(await publishProject(USER, baseDraft())).toMatchObject({
      ok: false,
      message: expect.stringMatching(/couldn't confirm/i),
    });
  });
});

describe("updateProject, uploadDocumentImage, and deleteProject", () => {
  it.each([false, true])(
    "keeps stored pictures on title edits (previews enabled: %s)",
    async (enabled) => {
      vi.stubEnv("IMAGE_PROXY_SECRET", enabled ? "fixture-for-signed-previews" : "");
      const image = { $type: "org.hypercerts.defs#uri", uri: "https://example.org/stored.jpg" };
      const edit = await readProjectDraft(
        {
          did: ORG,
          getRecord: async () => ({
            cid: "bafy1",
            value: { title: "Old", avatar: image, banner: image },
          }),
          listRecords: async () => ({ records: [] }),
        },
        "proj1",
      );
      if (!edit) throw new Error("Missing project");
      const preview = { kept: enabled ? expect.stringMatching(/^\/api\/image\?/) : null };
      expect(edit.initial.avatar).toEqual(preview);
      expect(edit.initial.banner).toEqual(preview);
      const result = await updateProject(
        edit.uri,
        edit.cid,
        { ...edit.initial, title: "New" },
        edit.keptDescription,
      );
      expect(result.ok).toBe(true);
      const patch = mocks.sdkUpdateProject.mock.calls[0][1];
      expect(patch.avatar).toBeUndefined();
      expect(patch.banner).toBeUndefined();
    },
  );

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
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `projects:${ORG}`,
      `project:${PROJ_URI}`,
      `feed:${ORG}`,
      "explore",
    ]);
  });

  it("asks for another place when the saved one picked is gone", async () => {
    const gone = `at://${ORG}/app.certified.location/gone`;
    mocks.sdkUpdateProject.mockRejectedValueOnce(
      new RecordResolutionError("not found", { target: gone, reason: "not_found" }),
    );
    const location = { kind: "saved" as const, uri: gone, name: "Gone", point: null };

    expect(await updateProject(PROJ_URI, "bafy1", baseDraft({ location }), false)).toMatchObject({
      ok: false,
      fields: { location: "That saved location could not be found. Pick another location." },
    });
  });

  it("uploads a description's image to the project's repository", async () => {
    const blob = {
      $type: "blob",
      ref: { $link: "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku" },
      mimeType: "image/png",
      size: 4,
    };
    mocks.uploadBlob.mockResolvedValueOnce(blob);
    const file = new File([new Uint8Array(4)], "diagram.png", { type: "image/png" });

    expect(await uploadDocumentImage(ORG, file)).toEqual({ ok: true, blob });
    expect(mocks.uploadBlob).toHaveBeenCalledExactlyOnceWith(expect.anything(), file, {
      repo: ORG,
    });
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
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `projects:${ORG}`,
      `project:${PROJ_URI}`,
      `feed:${ORG}`,
      "explore",
      `context:${PROJ_URI}`,
      `likes:${PROJ_URI}`,
      `reposts:${PROJ_URI}`,
    ]);
  });
});

describe("rate limits", () => {
  it("allows 30 project writes a minute per user, and writes nothing past that", async () => {
    mocks.countInWindow.mockResolvedValue(30);
    expect(await publishProject(ORG, baseDraft())).toMatchObject({ ok: true });
    mocks.createProject.mockClear();

    mocks.countInWindow.mockResolvedValue(31);
    expect(await publishProject(ORG, baseDraft())).toEqual(tooFast());
    expect(await updateProject(PROJ_URI, "bafy1", baseDraft(), false)).toEqual(tooFast());
    expect(await deleteProject(PROJ_URI)).toEqual(tooFast());
    expect(mocks.countInWindow.mock.calls).toEqual(Array(4).fill([`write:project:${USER}`, 60, 1]));
    expect(mocks.createProject).not.toHaveBeenCalled();
    expect(mocks.sdkUpdateProject).not.toHaveBeenCalled();
    expect(mocks.sdkDeleteProject).not.toHaveBeenCalled();
  });

  // Apart from saves: a description's images upload first, and mustn't use up its save.
  it("counts image uploads on their own, 120 a minute per user", async () => {
    const file = new File([new Uint8Array(4)], "a.png", { type: "image/png" });
    mocks.uploadBlob.mockResolvedValueOnce({ $type: "blob" });

    mocks.countInWindow.mockResolvedValueOnce(120);
    expect(await uploadDocumentImage(ORG, file)).toMatchObject({ ok: true });
    mocks.uploadBlob.mockClear();

    mocks.countInWindow.mockResolvedValueOnce(121);
    expect(await uploadDocumentImage(ORG, file)).toEqual(tooFast());
    expect(mocks.countInWindow.mock.calls).toEqual(Array(2).fill([`write:image:${USER}`, 60, 1]));
    expect(mocks.uploadBlob).not.toHaveBeenCalled();
  });
});
