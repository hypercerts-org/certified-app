import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  canEdit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkContext: vi.fn(),
  deleteEvaluation: vi.fn(),
  evaluationIndexed: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@hypercerts-org/sdk/context", () => ({
  deleteEvaluation: (...args: unknown[]) => mocks.deleteEvaluation(...args),
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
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
  mocks.waitForIndex.mockImplementation(async (check: () => Promise<boolean>) => check());
});

describe("deleteEvaluation", () => {
  it("rejects non-evaluation URIs before authenticating or calling the SDK", async () => {
    expect(
      await deleteEvaluation({ uri: `at://${USER}/org.hypercerts.claim.activity/3k2a` }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.deleteEvaluation).not.toHaveBeenCalled();
  });

  it("deletes a personal evaluation and invalidates deduplicated subject context tags", async () => {
    const res = await deleteEvaluation({
      uri: EVAL_URI,
      subjectUris: [SUBJECT, SECOND_SUBJECT, SUBJECT],
    });

    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteEvaluation).toHaveBeenCalledWith(
      {},
      { evaluation: { uri: EVAL_URI } },
      undefined,
    );
    expect(mocks.evaluationIndexed).toHaveBeenCalledWith(EVAL_URI);
    const invalidated = mocks.updateTag.mock.calls.flat();
    expect(invalidated).toEqual(
      expect.arrayContaining([
        `evaluations:${USER}`,
        `feed:${USER}`,
        `context:${SUBJECT}`,
        `context:${SECOND_SUBJECT}`,
      ]),
    );
    expect(invalidated.filter((tag) => tag === `context:${SUBJECT}`)).toHaveLength(1);
  });

  it("targets the organization repo via CGS when deleting an organization evaluation", async () => {
    const res = await deleteEvaluation({ uri: ORG_EVAL_URI });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteEvaluation).toHaveBeenCalledWith(
      {},
      { evaluation: { uri: ORG_EVAL_URI } },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`evaluations:${ORG}`, `feed:${ORG}`]),
    );
  });

  it("reports WriteOutcomeUnknownError as unknown without retrying or invalidating tags", async () => {
    mocks.deleteEvaluation.mockRejectedValueOnce(new WriteOutcomeUnknownError("timed out", []));
    const res = await deleteEvaluation({ uri: EVAL_URI, subjectUris: [SUBJECT] });
    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.deleteEvaluation).toHaveBeenCalledTimes(1);
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });
});
