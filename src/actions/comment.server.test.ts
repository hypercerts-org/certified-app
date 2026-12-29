import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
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
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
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
vi.mock("@/server/valkey", () => ({
  countInWindow: (...args: unknown[]) => mocks.countInWindow(...args),
  StoreUnavailableError: class StoreUnavailableError extends Error {},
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
import { tooFast } from "@/server/hypercerts/write/write-messages";
import { deleteComment, postComment } from "./comment";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SUBJECT = `at://${USER}/org.hypercerts.claim.activity/3k2a`;
const COMMENT_URI = `at://${USER}/org.hypercerts.context.attachment/3k2c`;
const ORG_COMMENT_URI = `at://${ORG}/org.hypercerts.context.attachment/3k2o`;
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
  mocks.getRecord.mockResolvedValue({ value: { contentType: "comment" } });
  mocks.countInWindow.mockResolvedValue(1);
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

const post = (input: Partial<Parameters<typeof postComment>[0]> = {}) =>
  postComment({ repo: USER, subject: SUBJECT, text: "Nice work", ...input });

describe("postComment", () => {
  it.each([
    ["an empty comment", { text: "   " }],
    ["a comment over the limit", { text: "a".repeat(MAX_COMMENT_LENGTH + 1) }],
    ["a repo that isn't a DID", { repo: "alice.example" }],
    ["a subject that isn't an AT-URI", { subject: "https://example.org" }],
  ])("refuses %s before reading the session", async (_, input) => {
    expect(await post(input)).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });

  // Counting graphemes is slow, and anyone can send any length.
  it("refuses a very long comment without counting its graphemes", async () => {
    const segment = vi.spyOn(Intl.Segmenter.prototype, "segment");
    expect(await post({ text: "a".repeat(50_000) })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(segment).not.toHaveBeenCalled();
  });

  it("posts a comment, assembles the author card with handle fallback, and expires its pages", async () => {
    useFixedClock();
    const res = await post({ text: "  Great impact!\nLine 2  " });

    expect(res).toMatchObject({
      ok: true,
      indexed: true,
      comment: {
        uri: COMMENT_URI,
        cid: "bafy1",
        rkey: "3k2c",
        text: "Great impact!\nLine 2",
        createdAt: FIXED_NOW_ISO,
        author: { did: USER, displayName: "Alice", handle: "alice.bsky.social" },
      },
    });
    expect(mocks.createAttachment).toHaveBeenCalledExactlyOnceWith(
      {},
      {
        title: "Great impact! Line 2",
        contentType: "comment",
        subjects: [{ uri: SUBJECT }],
        description: "Great impact!\nLine 2",
        createdAt: FIXED_NOW_ISO,
      },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`context:${SUBJECT}`, `feed:${USER}`]);
  });

  it("posts to the organization's repository through CGS", async () => {
    mocks.createAttachment.mockResolvedValueOnce({ uri: ORG_COMMENT_URI, cid: "bafy2" });
    expect(await post({ repo: ORG })).toMatchObject({ ok: true });
    expect(mocks.createAttachment).toHaveBeenCalledWith({}, expect.anything(), { repo: ORG });
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`context:${SUBJECT}`, `feed:${ORG}`]);
  });

  it("reports a lost connection as unknown, without retrying", async () => {
    mocks.createAttachment.mockRejectedValueOnce(new WriteOutcomeUnknownError("timed out", []));
    expect(await post()).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.createAttachment).toHaveBeenCalledTimes(1);
  });

  it("reports a failure before anything was sent as unavailable", async () => {
    mocks.sdkContext.mockRejectedValueOnce(new Error("no signing key"));
    expect(await post()).toMatchObject({ ok: false, reason: "unavailable" });
    expect(mocks.createAttachment).not.toHaveBeenCalled();
  });
});

describe("deleteComment", () => {
  it("refuses a URI that names no attachment before reading the session", async () => {
    expect(await deleteComment({ commentUri: SUBJECT, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
  });

  // Any member may delete a comment here, but only admins a project update.
  it.each([
    ["a project update", { value: { contentType: "update" } }],
    ["an attachment that no longer exists", null],
  ])("refuses to delete %s (#341)", async (_, record) => {
    mocks.getRecord.mockResolvedValueOnce(record);
    expect(await deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
  });

  it("deletes a verified comment attachment and expires context and feed tags", async () => {
    const res = await deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteAttachment).toHaveBeenCalledExactlyOnceWith(
      {},
      { attachment: { uri: COMMENT_URI } },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`context:${SUBJECT}`, `feed:${USER}`]);
  });

  it("reports a lost connection as unknown, and a group's refusal as forbidden", async () => {
    mocks.deleteAttachment.mockRejectedValueOnce(new WriteOutcomeUnknownError("502", []));
    expect(await deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unknown",
    });

    mocks.deleteAttachment.mockRejectedValueOnce(
      new WriteRejectedError("no", [], { status: 403, code: "Forbidden" }),
    );
    expect(await deleteComment({ commentUri: ORG_COMMENT_URI, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "forbidden",
      message: expect.stringContaining("admins and owners"),
    });
  });
});

describe("rate limit", () => {
  it.each([
    ["postComment", () => post()],
    ["deleteComment", () => deleteComment({ commentUri: COMMENT_URI, subject: SUBJECT })],
  ])("lets %s write 30 times a minute, then refuses without writing", async (_, act) => {
    mocks.countInWindow.mockResolvedValue(30);
    expect(await act()).toMatchObject({ ok: true });
    expect(mocks.countInWindow).toHaveBeenCalledExactlyOnceWith(`write:comment:${USER}`, 60, 1);

    mocks.createAttachment.mockClear();
    mocks.deleteAttachment.mockClear();
    mocks.countInWindow.mockResolvedValue(31);
    expect(await act()).toEqual(tooFast());
    expect(mocks.createAttachment).not.toHaveBeenCalled();
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
  });
});
