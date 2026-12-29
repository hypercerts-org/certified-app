import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  RecordResolutionError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AtUri } from "@/lib/records/identifiers";
import { readProjectDraft } from "@/server/hypercerts/write/record-drafts";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  canEdit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  getSdkContext: vi.fn(),
  fetchLatestCommit: vi.fn<(...args: unknown[]) => Promise<string>>(),
  createProject: vi.fn(),
  sdkUpdateProject: vi.fn(),
  sdkDeleteProject: vi.fn(),
  isProjectIndexed: vi.fn(),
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
  getSdkContext: (...args: unknown[]) => mocks.getSdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/latest-commit", () => ({
  fetchLatestCommit: (...args: unknown[]) => mocks.fetchLatestCommit(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  isProjectIndexed: (...args: unknown[]) => mocks.isProjectIndexed(...args),
  getIndexedProjectCid: (...args: unknown[]) => mocks.getIndexedProjectCid(...args),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/project", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/project")>()),
  createProject: (...args: unknown[]) => mocks.createProject(...args),
  updateProject: (...args: unknown[]) => mocks.sdkUpdateProject(...args),
  deleteProject: (...args: unknown[]) => mocks.sdkDeleteProject(...args),
}));

import { deleteProject, type ProjectDraft, publishProject, updateProject } from "./project";

const USER = "did:plc:user11111111111111111111" as const;
const ORG = "did:plc:org111111111111111111111" as const;
const PROJ_URI = `at://${ORG}/org.hypercerts.collection/proj1` as const;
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

const update = (draft: ProjectDraft, target: { uri?: AtUri; expectedCid?: string } = {}) =>
  updateProject({ uri: PROJ_URI, expectedCid: "bafy1", draft, ...target });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.countInWindow.mockResolvedValue(1);
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.canEdit.mockResolvedValue(true);
  mocks.getSdkContext.mockResolvedValue({});
  mocks.fetchLatestCommit.mockResolvedValue("bafycommit");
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
      expect(await publishProject({ repo: USER, draft })).toEqual({
        ok: false,
        reason: "invalid",
        message: "The project couldn't be published as entered.",
      });
    }
    expect(await update(baseDraft(), { expectedCid: "" })).toEqual({
      ok: false,
      reason: "invalid",
      message: "The changes couldn't be saved as entered.",
    });
    // Another collection's record, a handle for the account, and no record key.
    for (const uri of [
      `at://${ORG}/org.hypercerts.claim.activity/a1`,
      "at://alice.example.com/org.hypercerts.collection/proj1",
      `at://${ORG}/org.hypercerts.collection/..`,
    ] as const) {
      expect(await deleteProject({ uri })).toEqual({
        ok: false,
        reason: "invalid",
        message: "This project couldn't be deleted.",
      });
      expect(await update(baseDraft(), { uri })).toMatchObject({ ok: false });
    }
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("leaves the record's own rules to the SDK, and says when it refuses", async () => {
    mocks.createProject.mockRejectedValueOnce(new TypeError("createProject: invalid input"));
    expect(
      await publishProject({ repo: USER, draft: baseDraft({ shortDescription: " " }) }),
    ).toEqual({
      ok: false,
      reason: "invalid",
      message: "The project couldn't be published as entered.",
    });
    // Left out, not cleared: a new project has nothing to clear, and the SDK refuses null.
    expect(mocks.createProject.mock.calls[0][1]).toEqual({ title: "Watershed restoration" });
  });

  it("publishes via SDK for an organization and expires project, activity, actor, and explore tags", async () => {
    const res = await publishProject({
      repo: ORG,
      draft: baseDraft({
        location: { kind: "new", name: "Mt Elgon", point: { lat: 1.1, lng: 34.5 } },
      }),
    });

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
    expect(await publishProject({ repo: USER, draft: baseDraft() })).toMatchObject({
      ok: false,
      message: expect.stringMatching(/couldn't confirm/i),
    });
  });
});

describe("updateProject and deleteProject", () => {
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
      const result = await update({ ...edit.initial, title: "New" });
      expect(result.ok).toBe(true);
      const patch = mocks.sdkUpdateProject.mock.calls[0][1];
      expect(patch.avatar).toBeUndefined();
      expect(patch.banner).toBeUndefined();
    },
  );

  it("updates a project via SDK with CAS and expires project tags", async () => {
    const res = await update(
      baseDraft({
        shortDescription: "",
        description: { kept: "Rich text, as words." },
        banner: { kept: "https://cdn.bsky.app/banner.jpg" },
      }),
    );

    expect(res).toEqual({ ok: true, href: `/${ORG}/project/proj1`, indexed: true });
    expect(mocks.sdkUpdateProject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        project: { uri: PROJ_URI, cid: "bafy1" },
        title: "Watershed restoration",
        shortDescription: null,
      }),
      { repo: ORG },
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

  // Sending a kept place would make the SDK look it up again, and refuse any edit once that place
  // is gone; and it may be another account's, which couldn't be chosen here.
  it("leaves out a kept place, whoever published it", async () => {
    const kept = { uri: "at://did:plc:other/app.certified.location/gone", name: "Gone" };
    const res = await update(baseDraft({ location: { kept } }));
    expect(res.ok).toBe(true);
    expect(mocks.sdkUpdateProject.mock.calls[0][1].location).toBeUndefined();
    expect(mocks.fetchLatestCommit).not.toHaveBeenCalled();
  });

  // Only then: another member's write would otherwise refuse an edit it has nothing to do with.
  it("requires the organization's latest commit when the edit adds a new place", async () => {
    const location = { kind: "new" as const, name: "Mt Elgon", point: { lat: 1.1, lng: 34.5 } };
    await update(baseDraft({ location }));
    expect(mocks.sdkUpdateProject.mock.calls[0][2]).toEqual({
      repo: ORG,
      swapCommit: "bafycommit",
    });
    expect(mocks.updateTag.mock.calls.flat()).toContain(`locations:${ORG}`);
  });

  it("asks for another place when the saved one picked is gone", async () => {
    const gone = `at://${ORG}/app.certified.location/gone` as const;
    mocks.sdkUpdateProject.mockRejectedValueOnce(
      new RecordResolutionError("not found", { target: gone, reason: "not_found" }),
    );
    const location = { kind: "saved" as const, uri: gone, name: "Gone", point: null };

    expect(await update(baseDraft({ location }))).toMatchObject({
      ok: false,
      fields: { location: "That saved location could not be found. Pick another location." },
    });
  });

  it("reports a missing project and CAS conflict errors cleanly on updateProject", async () => {
    mocks.sdkUpdateProject.mockRejectedValueOnce(
      new RecordResolutionError("not found", { target: PROJ_URI, reason: "not_found" }),
    );
    const missing = await update(baseDraft());
    expect(missing).toEqual({ ok: false, message: "This project no longer exists." });

    mocks.sdkUpdateProject.mockRejectedValueOnce(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
    );
    const conflict = await update(baseDraft());
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.message).toContain("changed somewhere else");
  });

  it("deletes a project via SDK and expires project, feed, and explore tags", async () => {
    const res = await deleteProject({ uri: PROJ_URI });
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
