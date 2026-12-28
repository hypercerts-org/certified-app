import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn(),
  isMember: vi.fn(),
  sdkContext: vi.fn(),
  createAttachment: vi.fn(),
  deleteAttachment: vi.fn(),
  attachmentIndexed: vi.fn(),
  getActorCards: vi.fn(),
  getRecord: vi.fn(),
  getHandle: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  withinRateLimit: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: mocks.updateTag }));
vi.mock("@/server/valkey", () => ({ withinRateLimit: mocks.withinRateLimit }));
vi.mock("@hypercerts-org/sdk/context", () => ({
  createAttachment: mocks.createAttachment,
  deleteAttachment: mocks.deleteAttachment,
}));
vi.mock("@/server/auth/dal", () => ({ getOAuthSession: mocks.getOAuthSession }));
vi.mock("@/server/groups/cgs-members", () => ({ isMember: mocks.isMember }));
vi.mock("@/server/hypercerts/queries", () => ({
  attachmentIndexed: mocks.attachmentIndexed,
  getActorCards: mocks.getActorCards,
}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({
  readRepositoryFor: async () => ({ getRecord: mocks.getRecord }),
}));
vi.mock("@/server/hypercerts/write/sdk", () => ({
  sdkContext: mocks.sdkContext,
  writeTo: (session: { did: string }, repo: string) =>
    repo === session.did ? undefined : { repo },
  writeFailure: () => "unknown",
}));
vi.mock("@/server/external/identity", () => ({ getHandle: mocks.getHandle }));
vi.mock("@/server/hypercerts/write/index-wait", () => ({ waitForIndex: mocks.waitForIndex }));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));

import { commentTitle, MAX_COMMENT_LENGTH } from "@/lib/records/comments";
import { deleteComment, postComment } from "./comment";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SUBJECT = `at://${USER}/org.hypercerts.claim.activity/3k2a`;
const COMMENT_URI = `at://${USER}/org.hypercerts.context.attachment/3k2c`;

describe("comment helpers & actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOAuthSession.mockResolvedValue({ did: USER });
    mocks.isMember.mockResolvedValue(true);
    mocks.withinRateLimit.mockResolvedValue(true);
    mocks.sdkContext.mockResolvedValue({});
    mocks.getRecord.mockResolvedValue({ value: { contentType: "comment" } });
    mocks.waitForIndex.mockResolvedValue(true);
    mocks.getActorCards.mockResolvedValue([
      {
        did: USER,
        handle: "alice.bsky.social",
        displayName: "Alice",
        description: null,
        avatarUrl: null,
        isOrganization: false,
      },
    ]);
    mocks.getHandle.mockResolvedValue("alice.bsky.social");
  });

  it("truncates commentTitle on a grapheme boundary within 256 UTF-8 bytes", () => {
    const emoji = "🌱".repeat(100); // 400 UTF-8 bytes
    const title = commentTitle(emoji);
    expect(new TextEncoder().encode(title).length).toBeLessThanOrEqual(256);
    expect(title.endsWith("…")).toBe(true);
  });

  it("rejects empty and over-limit comments before calling the SDK", async () => {
    expect(await postComment({ repo: USER, subject: SUBJECT, text: "   " })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(
      await postComment({ repo: USER, subject: SUBJECT, text: "a".repeat(MAX_COMMENT_LENGTH + 1) }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    const segmentSpy = vi.spyOn(Intl.Segmenter.prototype, "segment");
    expect(
      await postComment({ repo: USER, subject: SUBJECT, text: "a".repeat(50_000) }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(segmentSpy).not.toHaveBeenCalled();
    segmentSpy.mockRestore();
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("rejects posting when signed out or not a member of the acting repo", async () => {
    mocks.getOAuthSession.mockResolvedValueOnce(null);
    expect(await postComment({ repo: USER, subject: SUBJECT, text: "Nice work" })).toMatchObject({
      ok: false,
      reason: "signed-out",
    });

    mocks.isMember.mockResolvedValueOnce(false);
    expect(await postComment({ repo: ORG, subject: SUBJECT, text: "Nice work" })).toMatchObject({
      ok: false,
      reason: "forbidden",
    });
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("posts a comment via SDK with contentType='comment' and expires context cache", async () => {
    mocks.createAttachment.mockResolvedValue({ uri: COMMENT_URI, cid: "bafy1" });
    const res = await postComment({
      repo: USER,
      subject: SUBJECT,
      text: "  Great impact!\nLine 2  ",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.comment.uri).toBe(COMMENT_URI);
    expect(res.comment.text).toBe("Great impact!\nLine 2");
    expect(res.comment.author.handle).toBe("alice.bsky.social");
    expect(mocks.createAttachment).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        title: "Great impact! Line 2",
        contentType: "comment",
        subjects: [{ uri: SUBJECT }],
        description: "Great impact!\nLine 2",
      }),
      undefined,
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`context:${SUBJECT}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
  });

  it("deletes a comment record via SDK deleteAttachment and expires context cache", async () => {
    mocks.deleteAttachment.mockResolvedValue(undefined);
    const res = await deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteAttachment).toHaveBeenCalledWith(
      {},
      { attachment: { uri: COMMENT_URI } },
      undefined,
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`context:${SUBJECT}`);
  });

  it("rejects deleting non-attachment URIs and non-comment attachments (#341)", async () => {
    const res = await deleteComment({ commentUri: SUBJECT, subject: SUBJECT });
    expect(res).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();

    mocks.getRecord.mockResolvedValueOnce({ value: { contentType: "update" } });
    const updateRes = await deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT });
    expect(updateRes).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
  });

  it("rejects posting and deleting comments when rate-limited without calling the SDK", async () => {
    mocks.withinRateLimit.mockResolvedValue(false);

    expect(await postComment({ repo: USER, subject: SUBJECT, text: "Nice work" })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(await deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.withinRateLimit).toHaveBeenCalledWith(`write:comment:${USER}`, 30);
    expect(mocks.createAttachment).not.toHaveBeenCalled();
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
  });
});
