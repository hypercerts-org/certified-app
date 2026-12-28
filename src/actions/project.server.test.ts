import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  RecordResolutionError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectDraft } from "./project";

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
  publishProject,
  updateProject,
  uploadProjectDocumentImage,
} from "./project";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const OTHER = "did:plc:othr11111111111111111111";
const PROJ_URI = `at://${ORG}/org.hypercerts.collection/proj1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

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
  it("refuses spoofed banner magic bytes and stores valid bytes under their sniffed MIME type", async () => {
    const spoofed = new Blob(["<svg onload=alert(1)>"], { type: "image/png" });
    expect(await publishProject(USER, baseDraft({ banner: spoofed }))).toMatchObject({
      ok: false,
      fields: { banner: "Use a JPEG, PNG or WebP image." },
    });
    expect(mocks.createProject).not.toHaveBeenCalled();

    const jpegAsPng = new Blob([JPEG_BYTES], { type: "image/png" });
    expect((await publishProject(USER, baseDraft({ banner: jpegAsPng }))).ok).toBe(true);
    const payload = mocks.createProject.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload.banner).toBeInstanceOf(Blob);
    expect((payload.banner as Blob).type).toBe("image/jpeg");
    expect("activities" in payload).toBe(false);
  });

  it("rejects foreign activity URIs and empty shortDescription with no activities before auth", async () => {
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

  it("caps activity fan-out at 200 and deduplicates activity URIs on publish", async () => {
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
  });

  it("enforces the per-user save rate limit before calling the SDK", async () => {
    mocks.countInWindow.mockResolvedValueOnce(31);
    expect((await publishProject(USER, baseDraft())).ok).toBe(false);
    expect(mocks.createProject).not.toHaveBeenCalled();
  });

  it("publishes an organization project via CGS and invalidates project, activity, feed, explore, and location tags", async () => {
    const ownActivity = `at://${ORG}/org.hypercerts.claim.activity/a1`;
    const res = await publishProject(
      ORG,
      baseDraft({
        shortDescription: "",
        activities: [ownActivity],
        location: { kind: "new", name: "Mt Elgon", point: { lat: 1.1, lng: 34.5 } },
      }),
    );

    expect(res).toEqual({ ok: true, href: `/${ORG}/project/proj1`, indexed: true });
    expect(mocks.createProject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        title: "Watershed restoration",
        activities: [{ activity: { uri: ownActivity } }],
      }),
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        `project:${PROJ_URI}`,
        `projects:${ORG}`,
        `activities:${ORG}`,
        `feed:${ORG}`,
        "explore",
        `locations:${ORG}`,
      ]),
    );
  });

  it("surfaces WriteOutcomeUnknownError as an unconfirmed outcome", async () => {
    mocks.createProject.mockRejectedValueOnce(new WriteOutcomeUnknownError("createProject", []));
    const res = await publishProject(USER, baseDraft());
    expect(res).toMatchObject({ ok: false, message: expect.stringMatching(/couldn't confirm/i) });
  });
});

describe("updateProject, uploadProjectDocumentImage, and deleteProject", () => {
  it("skips kept description and banner on updateProject and passes org swapCommit", async () => {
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
        shortDescription: null,
        activities: [{ activity: { uri: ownActivity } }],
      }),
      { repo: ORG, swapCommit: "bafycommit" },
    );
    const patchArg = mocks.sdkUpdateProject.mock.calls[0]?.[1] as Record<string, unknown>;
    expect("description" in patchArg).toBe(false);
    expect("banner" in patchArg).toBe(false);
    expect(mocks.updateTag.mock.calls.flat()).toContain(`project:${PROJ_URI}`);
  });

  it("maps CAS InvalidSwap conflicts and missing activity resolution errors on updateProject", async () => {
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
    expect(conflict).toMatchObject({
      ok: false,
      message: expect.stringContaining("changed somewhere else"),
    });
  });

  it("refuses spoofed magic bytes and uploads verified PNGs in uploadProjectDocumentImage", async () => {
    const spoofed = new File(["<svg></svg>"], "fake.png", { type: "image/png" });
    expect(await uploadProjectDocumentImage(USER, spoofed)).toMatchObject({
      ok: false,
      message: "Use a JPEG, PNG, or WebP image.",
    });
    expect(mocks.uploadBlob).not.toHaveBeenCalled();

    const uploadedBlob = {
      $type: "blob",
      ref: { $link: "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku" },
      mimeType: "image/png",
      size: PNG_BYTES.length,
    };
    mocks.uploadBlob.mockResolvedValueOnce(uploadedBlob);

    const png = new File([PNG_BYTES], "diagram.png", { type: "image/png" });
    const res = await uploadProjectDocumentImage(ORG, png);
    expect(res).toEqual({ ok: true, blob: uploadedBlob });
    expect(mocks.uploadBlob).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Uint8Array),
      expect.objectContaining({ mimeType: "image/png", repo: ORG }),
    );
  });

  it("deletes a project and invalidates project, projects, feed, explore, and context tags", async () => {
    const res = await deleteProject(ORG, "proj1");
    expect(res).toEqual({ ok: true, href: `/${ORG}/workspace/projects`, indexed: true });
    expect(mocks.sdkDeleteProject).toHaveBeenCalledWith(
      expect.anything(),
      { project: { uri: PROJ_URI } },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        `projects:${ORG}`,
        `project:${PROJ_URI}`,
        `feed:${ORG}`,
        "explore",
        `context:${PROJ_URI}`,
      ]),
    );
  });
});
