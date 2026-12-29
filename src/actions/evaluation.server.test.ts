import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  canEdit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkContext: vi.fn(),
  deleteEvaluation: vi.fn(),
  evaluationIndexed: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@hypercerts-org/sdk/context", () => ({
  deleteEvaluation: (...args: unknown[]) => mocks.deleteEvaluation(...args),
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
  canEdit: (...args: unknown[]) => mocks.canEdit(...args),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  evaluationIndexed: (...args: unknown[]) => mocks.evaluationIndexed(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));

import { SIGN_IN_DOESNT_ALLOW, tooFast } from "@/server/hypercerts/write/write-messages";
import { deleteEvaluation } from "./evaluation";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SUBJECT = `at://${ORG}/app.certified.actor.organization/self`;
const SECOND_SUBJECT = `at://${ORG}/org.hypercerts.claim.activity/3k2a`;
const EVAL_URI = `at://${USER}/org.hypercerts.context.evaluation/3k2e`;
const ORG_EVAL_URI = `at://${ORG}/org.hypercerts.context.evaluation/3k2o`;
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.canEdit.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
  mocks.evaluationIndexed.mockResolvedValue(false);
  mocks.deleteEvaluation.mockResolvedValue(undefined);
  mocks.countInWindow.mockResolvedValue(1);
  mocks.waitForIndex.mockImplementation(async (check: () => Promise<boolean>) => check());
});

describe("deleteEvaluation", () => {
  it.each([
    ["not a URI", { uri: "not-a-uri" }],
    ["another collection's URI", { uri: `at://${USER}/org.hypercerts.claim.activity/3k2a` }],
    ["a malformed subject", { uri: EVAL_URI, subjectUris: ["not-a-uri"] }],
    ["over 20 subjects", { uri: EVAL_URI, subjectUris: Array(21).fill(SUBJECT) }],
  ])("refuses %s before reading the session", async (_, input) => {
    expect(await deleteEvaluation(input)).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.deleteEvaluation).not.toHaveBeenCalled();
  });

  it("deletes a personal evaluation and expires each subject's context once", async () => {
    const res = await deleteEvaluation({
      uri: EVAL_URI,
      subjectUris: [SUBJECT, SECOND_SUBJECT, SUBJECT],
    });

    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteEvaluation).toHaveBeenCalledExactlyOnceWith(
      {},
      { evaluation: { uri: EVAL_URI } },
      undefined,
    );
    expect(mocks.evaluationIndexed).toHaveBeenCalledWith(EVAL_URI);
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `evaluations:${USER}`,
      `feed:${USER}`,
      `context:${SUBJECT}`,
      `context:${SECOND_SUBJECT}`,
    ]);
  });

  it("targets the organization repo via CGS when deleting an organization evaluation", async () => {
    const res = await deleteEvaluation({ uri: ORG_EVAL_URI });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteEvaluation).toHaveBeenCalledExactlyOnceWith(
      {},
      { evaluation: { uri: ORG_EVAL_URI } },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`evaluations:${ORG}`, `feed:${ORG}`]);
  });

  it("reports a lost connection as unknown, without retrying", async () => {
    mocks.deleteEvaluation.mockRejectedValueOnce(new WriteOutcomeUnknownError("timed out", []));
    const res = await deleteEvaluation({ uri: EVAL_URI, subjectUris: [SUBJECT] });
    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.deleteEvaluation).toHaveBeenCalledTimes(1);
  });

  it("blames the sign-in when a personal delete is refused, and the role when a group's is", async () => {
    mocks.deleteEvaluation.mockRejectedValue(
      new WriteRejectedError("no", [], { status: 403, code: "Forbidden" }),
    );
    expect(await deleteEvaluation({ uri: EVAL_URI })).toEqual({
      ok: false,
      reason: "forbidden",
      message: SIGN_IN_DOESNT_ALLOW,
    });
    expect(await deleteEvaluation({ uri: ORG_EVAL_URI })).toMatchObject({
      ok: false,
      reason: "forbidden",
      message: expect.stringContaining("admins and owners"),
    });
  });

  it("allows 30 deletes a minute, then refuses without writing", async () => {
    mocks.countInWindow.mockResolvedValue(30);
    expect(await deleteEvaluation({ uri: EVAL_URI })).toMatchObject({ ok: true });
    expect(mocks.countInWindow).toHaveBeenCalledExactlyOnceWith(`write:evaluation:${USER}`, 60, 1);

    mocks.deleteEvaluation.mockClear();
    mocks.countInWindow.mockResolvedValue(31);
    expect(await deleteEvaluation({ uri: EVAL_URI })).toEqual(tooFast());
    expect(mocks.deleteEvaluation).not.toHaveBeenCalled();
  });
});
