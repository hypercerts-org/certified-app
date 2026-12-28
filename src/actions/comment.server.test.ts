import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError } from "@hypercerts-org/sdk";
import { FIXED_NOW_ISO, useFixedClock } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkContext: vi.fn(),
  createAttachment: vi.fn(),
  deleteAttachment: vi.fn(),
  attachmentIndexed: vi.fn(),
  getActorCards: vi.fn(),
  getRecord: vi.fn(),
  getHandle: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@hypercerts-org/sdk/context", () => ({
  createAttachment: (...args: unknown[]) => mocks.createAttachment(...args),
  deleteAttachment: (...args: unknown[]) => mocks.deleteAttachment(...args),
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (...args: unknown[]) => mocks.isMember(...args),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  attachmentIndexed: (...args: unknown[]) => mocks.attachmentIndexed(...args),
  getActorCards: (...args: unknown[]) => mocks.getActorCards(...args),
}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({
  readRepositoryFor: async () => ({ getRecord: (...args: unknown[]) => mocks.getRecord(...args) }),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
}));
vi.mock("@/server/external/identity", () => ({
  getHandle: (...args: unknown[]) => mocks.getHandle(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));

import { MAX_COMMENT_LENGTH } from "@/lib/records/comments";
import { deleteComment, postComment } from "./comment";

const USER = "did:plc:user11111111111111111111";
const SUBJECT = `at://${USER}/org.hypercerts.claim.activity/3k2a`;
const COMMENT_URI = `at://${USER}/org.hypercerts.context.attachment/3k2c`;
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
  mocks.getRecord.mockResolvedValue({ value: { contentType: "comment" } });
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.createAttachment.mockResolvedValue({ uri: COMMENT_URI, cid: "bafy1" });
  mocks.deleteAttachment.mockResolvedValue(undefined);
  mocks.getActorCards.mockResolvedValue([
    {
      did: USER,
      handle: null,
      displayName: "Alice",
      description: null,
      avatarUrl: null,
      isOrganization: false,
    },
  ]);
  mocks.getHandle.mockResolvedValue("alice.bsky.social");
});

describe("postComment", () => {
  it("rejects empty and over-limit comments before authenticating or calling the SDK", async () => {
    expect(await postComment({ repo: USER, subject: SUBJECT, text: "   " })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(
      await postComment({ repo: USER, subject: SUBJECT, text: "a".repeat(MAX_COMMENT_LENGTH + 1) }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  it("posts a comment, assembles the author card with handle fallback, and invalidates caches", async () => {
    useFixedClock();
    const res = await postComment({
      repo: USER,
      subject: SUBJECT,
      text: "  Great impact!\nLine 2  ",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.comment).toMatchObject({
      uri: COMMENT_URI,
      cid: "bafy1",
      rkey: "3k2c",
      text: "Great impact!\nLine 2",
      createdAt: FIXED_NOW_ISO,
      author: { did: USER, displayName: "Alice", handle: "alice.bsky.social" },
    });
    expect(mocks.createAttachment).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        title: "Great impact! Line 2",
        contentType: "comment",
        subjects: [{ uri: SUBJECT }],
        description: "Great impact!\nLine 2",
        createdAt: FIXED_NOW_ISO,
      }),
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`context:${SUBJECT}`, `feed:${USER}`]),
    );
  });

  it("distinguishes WriteOutcomeUnknownError from transient failures via real writeFailure", async () => {
    mocks.createAttachment.mockRejectedValueOnce(new WriteOutcomeUnknownError("timed out", []));
    expect(await postComment({ repo: USER, subject: SUBJECT, text: "Hello" })).toMatchObject({
      ok: false,
      reason: "unknown",
    });

    mocks.createAttachment.mockRejectedValueOnce(new Error("socket reset"));
    expect(await postComment({ repo: USER, subject: SUBJECT, text: "Hello" })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
  });
});

describe("deleteComment", () => {
  it("refuses non-attachment URIs and non-comment attachments such as project updates (#341)", async () => {
    expect(await deleteComment({ commentUri: SUBJECT, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();

    mocks.getRecord.mockResolvedValueOnce({ value: { contentType: "update" } });
    expect(await deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
  });

  it("deletes a verified comment attachment and expires context and feed tags", async () => {
    const res = await deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteAttachment).toHaveBeenCalledWith(
      {},
      { attachment: { uri: COMMENT_URI } },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`context:${SUBJECT}`, `feed:${USER}`]),
    );
  });

  it("surfaces WriteOutcomeUnknownError on deleteComment without invalidating tags", async () => {
    mocks.deleteAttachment.mockRejectedValueOnce(new WriteOutcomeUnknownError("502", []));
    expect(await deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unknown",
    });
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });
});
