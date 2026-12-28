import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tooFast } from "@/server/hypercerts/write/write-messages";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  canEdit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkContext: vi.fn(),
  createAttachment: vi.fn(),
  updateAttachment: vi.fn(),
  deleteAttachment: vi.fn(),
  readRepositoryFor: vi.fn(),
  attachmentIndexed: vi.fn(),
  getIndexedAttachmentCid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@hypercerts-org/sdk/context", () => ({
  createAttachment: (...args: unknown[]) => mocks.createAttachment(...args),
  updateAttachment: (...args: unknown[]) => mocks.updateAttachment(...args),
  deleteAttachment: (...args: unknown[]) => mocks.deleteAttachment(...args),
}));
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
vi.mock("@/server/hypercerts/queries", () => ({
  attachmentIndexed: (...args: unknown[]) => mocks.attachmentIndexed(...args),
  getIndexedAttachmentCid: (...args: unknown[]) => mocks.getIndexedAttachmentCid(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/repo-reads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/repo-reads")>()),
  readRepositoryFor: (...args: unknown[]) => mocks.readRepositoryFor(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));

import { deleteUpdate, publishUpdate, saveUpdate, type UpdateDraft } from "./update";

const USER = "did:plc:user11111111111111111111";
const SUBJECT = `at://${USER}/org.hypercerts.collection/3k2a`;
const UPDATE_URI = `at://${USER}/org.hypercerts.context.attachment/3k2u`;
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;

const draft = (overrides: Partial<UpdateDraft> = {}): UpdateDraft => ({
  title: "Spring planting complete",
  shortDescription: "500 saplings planted.",
  description: "Detailed field notes.",
  links: ["example.org/report", ""],
  keptImages: [],
  newPhotos: [],
  ...overrides,
});
const publish = (overrides?: Partial<UpdateDraft>) =>
  publishUpdate({ repo: USER, subjectUri: SUBJECT, draft: draft(overrides) });
const save = (overrides?: Partial<UpdateDraft>, keptDescription = false) =>
  saveUpdate({
    repo: USER,
    rkey: "3k2u",
    expectedCid: "bafyread",
    subjectUri: SUBJECT,
    draft: draft(overrides),
    keptDescription,
  });
const remove = () => deleteUpdate({ repo: USER, rkey: "3k2u", subjectUri: SUBJECT });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.canEdit.mockResolvedValue(true);
  mocks.countInWindow.mockResolvedValue(1);
  mocks.sdkContext.mockResolvedValue({});
  mocks.readRepositoryFor.mockResolvedValue({
    did: USER,
    getRecord: vi.fn(async () => ({ cid: "bafy1", value: { content: [] } })),
  });
  mocks.createAttachment.mockResolvedValue({ uri: UPDATE_URI, cid: "bafy1" });
  mocks.updateAttachment.mockResolvedValue({ uri: UPDATE_URI, cid: "bafy2" });
  mocks.deleteAttachment.mockResolvedValue(undefined);
  mocks.waitForIndex.mockResolvedValue(true);
});

describe("update input and rate limit", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["publishUpdate, link", () => publish({ links: ["javascript:alert(1)"] })],
    ["publishUpdate, photo", () => publish({ newPhotos: ["photo.png" as unknown as File] })],
    ["publishUpdate, description", () => publish({ description: { blocks: "none" } as never })],
    ["saveUpdate, link", () => save({ links: ["javascript:alert(1)"] })],
    ["saveUpdate, kept images", () => save({ keptImages: ["bafy1"] as never })],
    [
      "deleteUpdate, record key",
      () => deleteUpdate({ repo: USER, rkey: "a/b", subjectUri: SUBJECT }),
    ],
  ])("%s: refuses malformed input before reading the session", async (_name, act) => {
    expect(await act()).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("allows 30 update writes a minute per user, and writes nothing past that", async () => {
    mocks.countInWindow.mockResolvedValue(30);
    expect(await publish()).toMatchObject({ ok: true });
    mocks.createAttachment.mockClear();

    mocks.countInWindow.mockResolvedValue(31);
    for (const act of [publish, save, remove]) expect(await act()).toEqual(tooFast());
    expect(mocks.countInWindow.mock.calls).toEqual(Array(4).fill([`write:update:${USER}`, 60, 1]));
    expect(mocks.createAttachment).not.toHaveBeenCalled();
    expect(mocks.updateAttachment).not.toHaveBeenCalled();
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
  });
});

describe("publishUpdate", () => {
  it("publishes an update with its photos and links and invalidates cache tags", async () => {
    const photo = new File([new Uint8Array(4)], "field.png", { type: "image/png" });

    expect(await publish({ newPhotos: [photo] })).toEqual({
      ok: true,
      uri: UPDATE_URI,
      indexed: true,
    });
    expect(mocks.createAttachment).toHaveBeenCalledExactlyOnceWith(
      {},
      {
        title: "Spring planting complete",
        contentType: "update",
        subjects: [{ uri: SUBJECT }],
        shortDescription: "500 saplings planted.",
        description: "Detailed field notes.",
        content: [photo, "https://example.org/report"],
      },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `context:${SUBJECT}`,
      `project:${SUBJECT}`,
      `feed:${USER}`,
    ]);
  });

  it("surfaces WriteOutcomeUnknownError as unknown", async () => {
    mocks.createAttachment.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    expect(await publish()).toMatchObject({ ok: false, reason: "unknown" });
  });
});

describe("saveUpdate", () => {
  const blob = (cid: string, mimeType: string) => ({
    $type: "org.hypercerts.defs#smallBlob",
    blob: { $type: "blob", ref: { $link: cid }, mimeType, size: 4 },
  });
  const [KEPT, REMOVED, PDF] = ["a", "b", "c"].map(
    (end) => `bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyk${end}`,
  );

  // The CID is the one the form read, not the stored one: a change since then must conflict.
  it("saves over the version the form read, with kept photos and other files but not removed ones", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: USER,
      getRecord: async () => ({
        cid: "bafystored",
        value: {
          content: [
            blob(KEPT, "image/png"),
            blob(REMOVED, "image/png"),
            blob(PDF, "application/pdf"),
          ],
        },
      }),
    });
    const photo = new File([new Uint8Array(4)], "new.png", { type: "image/png" });

    const res = await save({
      keptImages: [{ cid: KEPT, thumbnailUrl: "" }],
      newPhotos: [photo],
      shortDescription: "",
    });

    expect(res).toEqual({ ok: true, uri: UPDATE_URI, cid: "bafy2", indexed: true });
    expect(mocks.updateAttachment).toHaveBeenCalledExactlyOnceWith(
      {},
      {
        attachment: { uri: UPDATE_URI, cid: "bafyread" },
        title: "Spring planting complete",
        shortDescription: null,
        description: "Detailed field notes.",
        content: [{ blobCid: KEPT }, { blobCid: PDF }, photo, "https://example.org/report"],
      },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `context:${SUBJECT}`,
      `project:${SUBJECT}`,
      `feed:${USER}`,
    ]);
  });

  it("leaves a description the form can't show as stored", async () => {
    await save({}, true);
    const patch = mocks.updateAttachment.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(patch.description).toBeUndefined();
  });

  it("says when the update no longer exists", async () => {
    mocks.readRepositoryFor.mockResolvedValueOnce({ did: USER, getRecord: async () => null });
    expect(await save()).toMatchObject({ ok: false, message: "This update no longer exists." });
    expect(mocks.updateAttachment).not.toHaveBeenCalled();
  });

  it("reports compare-and-swap InvalidSwap conflicts cleanly", async () => {
    mocks.updateAttachment.mockRejectedValueOnce(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
    );
    expect(await save()).toMatchObject({ ok: false, reason: "conflict" });
  });
});

describe("deleteUpdate", () => {
  it("deletes an update via SDK deleteAttachment and invalidates cache tags", async () => {
    expect(await remove()).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteAttachment).toHaveBeenCalledExactlyOnceWith(
      {},
      { attachment: { uri: UPDATE_URI } },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `context:${SUBJECT}`,
      `project:${SUBJECT}`,
      `feed:${USER}`,
    ]);
  });

  it("surfaces WriteOutcomeUnknownError as unknown", async () => {
    mocks.deleteAttachment.mockRejectedValueOnce(new WriteOutcomeUnknownError("502", []));
    expect(await remove()).toMatchObject({ ok: false, reason: "unknown" });
  });
});
