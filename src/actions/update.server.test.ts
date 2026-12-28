import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@hypercerts-org/sdk/context", () => ({
  createAttachment: (...args: unknown[]) => mocks.createAttachment(...args),
  updateAttachment: (...args: unknown[]) => mocks.updateAttachment(...args),
  deleteAttachment: (...args: unknown[]) => mocks.deleteAttachment(...args),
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

import { deleteUpdate, publishUpdate, saveUpdate } from "./update";

const USER = "did:plc:user11111111111111111111";
const SUBJECT = `at://${USER}/org.hypercerts.collection/3k2a`;
const UPDATE_URI = `at://${USER}/org.hypercerts.context.attachment/3k2u`;
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function makePublishForm(overrides: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("repo", overrides.repo ?? USER);
  fd.set("subjectUri", overrides.subjectUri ?? SUBJECT);
  fd.set("title", overrides.title ?? "Spring planting complete");
  fd.set("shortDescription", overrides.shortDescription ?? "500 saplings planted.");
  fd.set("description", overrides.description ?? "Detailed field notes.");
  fd.set("links", overrides.links ?? JSON.stringify(["https://example.org/report"]));
  return fd;
}

function makeSaveForm(overrides: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("repo", overrides.repo ?? USER);
  fd.set("rkey", overrides.rkey ?? "3k2u");
  fd.set("expectedCid", overrides.expectedCid ?? "bafy1");
  fd.set("subjectUri", overrides.subjectUri ?? SUBJECT);
  fd.set("title", overrides.title ?? "Updated title");
  fd.set("shortDescription", overrides.shortDescription ?? "");
  fd.set("description", overrides.description ?? "New text");
  fd.set("keptImageCids", overrides.keptImageCids ?? "[]");
  fd.set("links", overrides.links ?? "[]");
  return fd;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.canEdit.mockResolvedValue(true);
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

describe("publishUpdate", () => {
  it("rejects javascript: links before authenticating or writing", async () => {
    const res = await publishUpdate(
      makePublishForm({ links: JSON.stringify(["javascript:alert(1)"]) }),
    );
    expect(res).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("refuses spoofed image magic bytes claiming to be PNG", async () => {
    const fd = makePublishForm();
    fd.append("files", new File(["<svg onload=alert(1)>"], "fake.png", { type: "image/png" }));

    const res = await publishUpdate(fd);

    expect(res).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("publishes an update with verified images and links and invalidates cache tags", async () => {
    const fd = makePublishForm();
    fd.append("files", new File([PNG_BYTES], "field.png", { type: "image/png" }));

    const res = await publishUpdate(fd);

    expect(res).toEqual({ ok: true, uri: UPDATE_URI, indexed: true });
    expect(mocks.createAttachment).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        title: "Spring planting complete",
        contentType: "update",
        subjects: [{ uri: SUBJECT }],
        shortDescription: "500 saplings planted.",
        description: "Detailed field notes.",
        content: [expect.any(Blob), "https://example.org/report"],
      }),
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`context:${SUBJECT}`, `project:${SUBJECT}`, `feed:${USER}`]),
    );
  });

  it("surfaces WriteOutcomeUnknownError as unknown without invalidating tags", async () => {
    mocks.createAttachment.mockRejectedValueOnce(new WriteOutcomeUnknownError("timeout", []));
    expect(await publishUpdate(makePublishForm())).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });
});

describe("saveUpdate", () => {
  it("preserves kept images and non-image blobs while dropping removed images", async () => {
    const KEPT_IMG_CID = "bafkreikeptimageaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const DROPPED_IMG_CID = "bafkreidropimagebbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const PDF_CID = "bafkreipdfdocccccccccccccccccccccccccccccccccccccccccccccc";

    mocks.readRepositoryFor.mockResolvedValueOnce({
      did: USER,
      getRecord: vi.fn(async () => ({
        cid: "bafy1",
        value: {
          content: [
            {
              blob: { $type: "blob", ref: { $link: KEPT_IMG_CID }, mimeType: "image/png", size: 9 },
            },
            {
              blob: {
                $type: "blob",
                ref: { $link: DROPPED_IMG_CID },
                mimeType: "image/png",
                size: 9,
              },
            },
            {
              blob: {
                $type: "blob",
                ref: { $link: PDF_CID },
                mimeType: "application/pdf",
                size: 120,
              },
            },
          ],
        },
      })),
    });

    const res = await saveUpdate(
      makeSaveForm({
        keptImageCids: JSON.stringify([KEPT_IMG_CID]),
        links: JSON.stringify(["https://example.org/follow-up"]),
      }),
    );

    expect(res).toEqual({ ok: true, uri: UPDATE_URI, cid: "bafy2", indexed: true });
    expect(mocks.updateAttachment).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        attachment: { uri: UPDATE_URI, cid: "bafy1" },
        content: [{ blobCid: KEPT_IMG_CID }, { blobCid: PDF_CID }, "https://example.org/follow-up"],
      }),
      undefined,
    );
  });

  it("reports compare-and-swap InvalidSwap conflicts cleanly", async () => {
    mocks.updateAttachment.mockRejectedValueOnce(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
    );
    expect(await saveUpdate(makeSaveForm())).toMatchObject({ ok: false, reason: "conflict" });
  });
});

describe("deleteUpdate", () => {
  it("deletes an update via SDK deleteAttachment and invalidates cache tags", async () => {
    const res = await deleteUpdate({ repo: USER, rkey: "3k2u", subjectUri: SUBJECT });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteAttachment).toHaveBeenCalledWith(
      {},
      { attachment: { uri: UPDATE_URI } },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`context:${SUBJECT}`, `project:${SUBJECT}`, `feed:${USER}`]),
    );
  });

  it("surfaces WriteOutcomeUnknownError on deleteUpdate without invalidating tags", async () => {
    mocks.deleteAttachment.mockRejectedValueOnce(new WriteOutcomeUnknownError("502", []));
    expect(await deleteUpdate({ repo: USER, rkey: "3k2u", subjectUri: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unknown",
    });
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });
});
