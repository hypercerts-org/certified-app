import { WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tooFast } from "@/server/hypercerts/write/write-messages";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn(),
  isMember: vi.fn(),
  canEdit: vi.fn(),
  sdkContext: vi.fn(),
  createAttachment: vi.fn(),
  updateAttachment: vi.fn(),
  deleteAttachment: vi.fn(),
  readRepositoryFor: vi.fn(),
  attachmentIndexed: vi.fn(),
  getIndexedAttachmentCid: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  withinRateLimit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: mocks.updateTag }));
vi.mock("@/server/http/rate-limit", () => ({ withinRateLimit: mocks.withinRateLimit }));
vi.mock("@hypercerts-org/sdk/context", () => ({
  createAttachment: mocks.createAttachment,
  updateAttachment: mocks.updateAttachment,
  deleteAttachment: mocks.deleteAttachment,
}));
vi.mock("@/server/auth/dal", () => ({ getOAuthSession: mocks.getOAuthSession }));
vi.mock("@/server/groups/cgs-members", () => ({
  isMember: mocks.isMember,
  canEdit: mocks.canEdit,
}));
vi.mock("@/server/hypercerts/queries", () => ({
  attachmentIndexed: mocks.attachmentIndexed,
  getIndexedAttachmentCid: mocks.getIndexedAttachmentCid,
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/hypercerts/write/sdk")>();
  return {
    ...actual,
    sdkContext: mocks.sdkContext,
    writeTo: (session: { did: string }, repo: string) =>
      repo === session.did ? undefined : { repo },
  };
});
vi.mock("@/server/hypercerts/write/repo-reads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/hypercerts/write/repo-reads")>();
  return {
    ...actual,
    readRepositoryFor: mocks.readRepositoryFor,
  };
});
vi.mock("@/server/hypercerts/write/index-wait", () => ({ waitForIndex: mocks.waitForIndex }));

import { deleteUpdate, publishUpdate, saveUpdate, type UpdateDraft } from "./update";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SUBJECT = `at://${USER}/org.hypercerts.collection/3k2a`;
const UPDATE_URI = `at://${USER}/org.hypercerts.context.attachment/3k2u`;

const draft = (overrides: Partial<UpdateDraft> = {}): UpdateDraft => ({
  title: "Spring planting complete",
  shortDescription: "500 saplings planted.",
  description: "Detailed field notes.",
  links: ["example.org/report", ""],
  keptImages: [],
  newPhotos: [],
  ...overrides,
});
const publish = (overrides?: Partial<UpdateDraft>, repo = USER) =>
  publishUpdate({ repo, subjectUri: SUBJECT, draft: draft(overrides) });
const save = (overrides?: Partial<UpdateDraft>, keptDescription = false) =>
  saveUpdate({
    repo: USER,
    rkey: "3k2u",
    expectedCid: "bafy1",
    subjectUri: SUBJECT,
    draft: draft(overrides),
    keptDescription,
  });

describe("update-actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOAuthSession.mockResolvedValue({ did: USER });
    mocks.isMember.mockResolvedValue(true);
    mocks.canEdit.mockResolvedValue(true);
    mocks.withinRateLimit.mockResolvedValue(true);
    mocks.sdkContext.mockResolvedValue({});
    mocks.readRepositoryFor.mockResolvedValue({
      did: USER,
      getRecord: vi.fn(async () => ({ cid: "bafy1", value: { content: [] } })),
    });
    mocks.waitForIndex.mockResolvedValue(true);
  });

  it("rejects publishing when signed out", async () => {
    mocks.getOAuthSession.mockResolvedValue(null);
    const res = await publish();
    expect(res).toMatchObject({ ok: false, reason: "signed-out" });
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("rejects publishing when caller is not a member of the repo", async () => {
    mocks.isMember.mockResolvedValue(false);
    const res = await publish({}, ORG);
    expect(res).toMatchObject({ ok: false, reason: "forbidden" });
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("refuses what the form wouldn't send before calling auth", async () => {
    for (const wrong of [
      { links: ["javascript:alert(1)"] },
      { newPhotos: ["photo.png" as unknown as File] },
      { description: { blocks: "none" } as never },
    ]) {
      expect(await publish(wrong)).toMatchObject({ ok: false, reason: "invalid" });
    }
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it("publishes an update via SDK and expires timeline/project/feed cache tags", async () => {
    mocks.createAttachment.mockResolvedValue({ uri: UPDATE_URI, cid: "bafy1" });
    const res = await publish();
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
    mocks.updateAttachment.mockRejectedValue(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
    );
    const res = await save();
    expect(res).toMatchObject({ ok: false, reason: "conflict" });
  });

  it("keeps the chosen photos, other files and a description the form can't show", async () => {
    const blob = (cid: string, mimeType: string) => ({
      $type: "org.hypercerts.defs#smallBlob",
      blob: { $type: "blob", ref: { $link: cid }, mimeType, size: 4 },
    });
    const [KEPT, REMOVED, PDF] = ["a", "b", "c"].map(
      (end) => `bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyk${end}`,
    );
    mocks.readRepositoryFor.mockResolvedValue({
      did: USER,
      getRecord: async () => ({
        cid: "bafy1",
        value: {
          content: [
            blob(KEPT, "image/png"),
            blob(REMOVED, "image/png"),
            blob(PDF, "application/pdf"),
          ],
        },
      }),
    });
    mocks.updateAttachment.mockResolvedValue({ uri: UPDATE_URI, cid: "bafy2" });
    const photo = new File([new Uint8Array(4)], "new.png", { type: "image/png" });

    await save(
      { keptImages: [{ cid: KEPT, thumbnailUrl: "" }], newPhotos: [photo], shortDescription: "" },
      true,
    );

    expect(mocks.updateAttachment).toHaveBeenCalledWith(
      {},
      {
        attachment: { uri: UPDATE_URI, cid: "bafy1" },
        title: "Spring planting complete",
        shortDescription: null,
        content: [{ blobCid: KEPT }, { blobCid: PDF }, photo, "https://example.org/report"],
      },
      undefined,
    );
  });

  it("deletes an update via SDK deleteAttachment and expires cache tags", async () => {
    mocks.deleteAttachment.mockResolvedValue(undefined);
    const res = await deleteUpdate({ repo: USER, rkey: "3k2u", subjectUri: SUBJECT });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteAttachment).toHaveBeenCalledWith(
      {},
      { attachment: { uri: UPDATE_URI } },
      undefined,
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`context:${SUBJECT}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`project:${SUBJECT}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
  });

  it("rejects update writes when rate-limited without calling the SDK", async () => {
    mocks.withinRateLimit.mockResolvedValue(false);

    expect(await publish()).toEqual(tooFast());
    expect(await save()).toEqual(tooFast());

    expect(await deleteUpdate({ repo: USER, rkey: "3k2u", subjectUri: SUBJECT })).toEqual(
      tooFast(),
    );

    expect(mocks.withinRateLimit).toHaveBeenCalledWith(`write:update:${USER}`, 30);
    expect(mocks.createAttachment).not.toHaveBeenCalled();
    expect(mocks.updateAttachment).not.toHaveBeenCalled();
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
  });
});
