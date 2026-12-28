import { WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("@/server/valkey", () => ({ withinRateLimit: mocks.withinRateLimit }));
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

import { deleteUpdate, publishUpdate, saveUpdate } from "./update";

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
    mocks.updateAttachment.mockRejectedValue(
      new WriteRejectedError("stale", [], { status: 400, code: "InvalidSwap" }),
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

    expect(await publishUpdate(makePublishForm())).toMatchObject({
      ok: false,
      reason: "unavailable",
    });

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
    expect(await saveUpdate(fd)).toMatchObject({ ok: false, reason: "unavailable" });

    expect(await deleteUpdate({ repo: USER, rkey: "3k2u", subjectUri: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });

    expect(mocks.withinRateLimit).toHaveBeenCalledWith(`write:update:${USER}`, 30);
    expect(mocks.createAttachment).not.toHaveBeenCalled();
    expect(mocks.updateAttachment).not.toHaveBeenCalled();
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
  });
});
