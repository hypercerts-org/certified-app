import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn(),
  isMember: vi.fn(),
  sdkContext: vi.fn(),
  createAttachment: vi.fn(),
  uploadBlob: vi.fn(),
  editableRepository: vi.fn(),
  getAttachmentForEditing: vi.fn(),
  updateAttachmentRecord: vi.fn(),
  deleteAttachmentRecord: vi.fn(),
  attachmentIndexed: vi.fn(),
  getIndexedAttachmentCid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: mocks.updateTag }));
vi.mock("@hypercerts-org/sdk/context", () => ({ createAttachment: mocks.createAttachment }));
vi.mock("@hypercerts-org/sdk/blob", () => ({ uploadBlob: mocks.uploadBlob }));
vi.mock("@/lib/auth/dal", () => ({ getOAuthSession: mocks.getOAuthSession }));
vi.mock("@/lib/cgs", () => ({ isMember: mocks.isMember }));
vi.mock("@/lib/hypercerts/queries", () => ({
  attachmentIndexed: mocks.attachmentIndexed,
  getIndexedAttachmentCid: mocks.getIndexedAttachmentCid,
}));
vi.mock("@/lib/hypercerts/sdk", () => ({
  sdkContext: mocks.sdkContext,
  writeTo: (session: { did: string }, repo: string) =>
    repo === session.did ? undefined : { repo },
  writeFailure: () => "unknown",
}));
vi.mock("@/lib/hypercerts/writes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/hypercerts/writes")>();
  return {
    WriteError: actual.WriteError,
    editableRepository: mocks.editableRepository,
    getAttachmentForEditing: mocks.getAttachmentForEditing,
    updateAttachmentRecord: mocks.updateAttachmentRecord,
    deleteAttachmentRecord: mocks.deleteAttachmentRecord,
  };
});
vi.mock("@/lib/hypercerts/index-wait", () => ({ waitForIndex: mocks.waitForIndex }));

import { WriteError } from "@/lib/hypercerts/writes";
import { deleteUpdate, loadUpdateForEditing, publishUpdate, saveUpdate } from "./update-actions";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SUBJECT = `at://${USER}/org.hypercerts.collection/3k2a`;
const UPDATE_URI = `at://${USER}/org.hypercerts.context.attachment/3k2u`;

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

describe("update-actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOAuthSession.mockResolvedValue({ did: USER });
    mocks.isMember.mockResolvedValue(true);
    mocks.sdkContext.mockResolvedValue({});
    mocks.editableRepository.mockResolvedValue({ did: USER });
    mocks.waitForIndex.mockResolvedValue(true);
  });

  it("rejects publishing when signed out", async () => {
    mocks.getOAuthSession.mockResolvedValue(null);
    const res = await publishUpdate(makePublishForm());
    expect(res).toMatchObject({ ok: false, reason: "signed-out" });
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("rejects publishing when caller is not a member of the repo", async () => {
    mocks.isMember.mockResolvedValue(false);
    const res = await publishUpdate(makePublishForm({ repo: ORG }));
    expect(res).toMatchObject({ ok: false, reason: "forbidden" });
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("rejects invalid non-http links before writing", async () => {
    const res = await publishUpdate(
      makePublishForm({ links: JSON.stringify(["javascript:alert(1)"]) }),
    );
    expect(res).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("publishes an update via SDK and expires timeline/project/feed cache tags", async () => {
    mocks.createAttachment.mockResolvedValue({ uri: UPDATE_URI, cid: "bafy1" });
    const res = await publishUpdate(makePublishForm());
    expect(res).toEqual({ ok: true, uri: UPDATE_URI, indexed: true });
    expect(mocks.createAttachment).toHaveBeenCalledWith(
      {},
      {
        title: "Spring planting complete",
        contentType: "update",
        subjects: [{ uri: SUBJECT }],
        shortDescription: "500 saplings planted.",
        description: "Detailed field notes.",
        content: ["https://example.org/report"],
      },
      undefined,
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`context:${SUBJECT}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${SUBJECT}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
  });

  it("reports compare-and-swap conflict on saveUpdate", async () => {
    mocks.updateAttachmentRecord.mockRejectedValue(
      new WriteError("conflict", "The record changed since it was read"),
    );
    const fd = new FormData();
    fd.set("repo", USER);
    fd.set("rkey", "3k2u");
    fd.set("expectedCid", "bafy1");
    fd.set("subjectUri", SUBJECT);
    fd.set("title", "Updated title");
    fd.set("shortDescription", "");
    fd.set("description", "New text");
    fd.set("keptImageCids", "[]");
    fd.set("links", "[]");

    const res = await saveUpdate(fd);
    expect(res).toMatchObject({ ok: false, reason: "conflict" });
  });

  it("loads an update for editing only when editableRepository authorizes the caller", async () => {
    mocks.editableRepository.mockResolvedValue(null);
    const res = await loadUpdateForEditing({ repo: ORG, rkey: "3k2u" });
    expect(res).toMatchObject({ ok: false, reason: "forbidden" });
    expect(mocks.getAttachmentForEditing).not.toHaveBeenCalled();
  });

  it("deletes an update and expires cache tags", async () => {
    mocks.deleteAttachmentRecord.mockResolvedValue(undefined);
    const res = await deleteUpdate({ repo: USER, rkey: "3k2u", subjectUri: SUBJECT });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteAttachmentRecord).toHaveBeenCalledWith({ did: USER }, "3k2u");
    expect(mocks.updateTag).toHaveBeenCalledWith(`context:${SUBJECT}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${SUBJECT}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
  });
});
