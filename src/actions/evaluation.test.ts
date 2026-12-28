import { WriteOutcomeUnknownError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn(),
  canEdit: vi.fn(),
  sdkContext: vi.fn(),
  deleteEvaluation: vi.fn(),
  evaluationIndexed: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  withinRateLimit: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: mocks.updateTag }));
vi.mock("@/server/valkey", () => ({ withinRateLimit: mocks.withinRateLimit }));
vi.mock("@hypercerts-org/sdk/context", () => ({
  deleteEvaluation: mocks.deleteEvaluation,
}));
vi.mock("@/server/auth/dal", () => ({ getOAuthSession: mocks.getOAuthSession }));
vi.mock("@/server/groups/cgs-members", () => ({ canEdit: mocks.canEdit }));
vi.mock("@/server/hypercerts/queries", () => ({
  evaluationIndexed: mocks.evaluationIndexed,
}));
vi.mock("@/server/hypercerts/write/sdk", async () => {
  const actual = await vi.importActual<typeof import("@/server/hypercerts/write/sdk")>(
    "@/server/hypercerts/write/sdk",
  );
  return {
    ...actual,
    sdkContext: mocks.sdkContext,
    writeTo: (session: { did: string }, repo: string) =>
      repo === session.did ? undefined : { repo },
  };
});
vi.mock("@/server/hypercerts/write/index-wait", () => ({ waitForIndex: mocks.waitForIndex }));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));

import { SIGN_IN_DOESNT_ALLOW } from "@/server/hypercerts/write/write-messages";
import { deleteEvaluation } from "./evaluation";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org222222222222222222222";
const SUBJECT = `at://${ORG}/app.certified.actor.organization/self`;
const SECOND_SUBJECT = `at://${ORG}/org.hypercerts.claim.activity/3k2a`;
const EVAL_URI = `at://${USER}/org.hypercerts.context.evaluation/3k2e`;
const ORG_EVAL_URI = `at://${ORG}/org.hypercerts.context.evaluation/3k2o`;

describe("deleteEvaluation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOAuthSession.mockResolvedValue({ did: USER });
    mocks.canEdit.mockResolvedValue(true);
    mocks.withinRateLimit.mockResolvedValue(true);
    mocks.sdkContext.mockResolvedValue({});
    mocks.evaluationIndexed.mockResolvedValue(false);
    mocks.waitForIndex.mockImplementation(async (check: () => Promise<boolean>) => check());
  });

  it("rejects malformed or non-evaluation URIs before authenticating or calling the SDK", async () => {
    expect(await deleteEvaluation({ uri: "not-a-uri" })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(
      await deleteEvaluation({ uri: `at://${USER}/org.hypercerts.claim.activity/3k2a` }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.deleteEvaluation).not.toHaveBeenCalled();
  });

  it("rejects signed-out callers and unauthorized org editors", async () => {
    mocks.getOAuthSession.mockResolvedValueOnce(null);
    expect(await deleteEvaluation({ uri: EVAL_URI })).toMatchObject({
      ok: false,
      reason: "signed-out",
    });

    mocks.canEdit.mockResolvedValueOnce(false);
    const orgDenied = await deleteEvaluation({ uri: ORG_EVAL_URI });
    expect(orgDenied).toMatchObject({ ok: false, reason: "forbidden" });
    if (!orgDenied.ok) expect(orgDenied.message).not.toBe(SIGN_IN_DOESNT_ALLOW);

    mocks.canEdit.mockResolvedValueOnce(false);
    const personalDenied = await deleteEvaluation({ uri: EVAL_URI });
    expect(personalDenied).toMatchObject({
      ok: false,
      reason: "forbidden",
      message: SIGN_IN_DOESNT_ALLOW,
    });
    expect(mocks.deleteEvaluation).not.toHaveBeenCalled();
  });

  it("deletes a personal evaluation via SDK and expires evaluations, feed, and all subject context tags", async () => {
    mocks.deleteEvaluation.mockResolvedValue(undefined);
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
    expect(mocks.updateTag).toHaveBeenCalledWith(`evaluations:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${USER}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`context:${SUBJECT}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`context:${SECOND_SUBJECT}`);
    expect(mocks.updateTag).toHaveBeenCalledTimes(4);
  });

  it("targets the organization repo via CGS when deleting an organization evaluation", async () => {
    mocks.deleteEvaluation.mockResolvedValue(undefined);
    const res = await deleteEvaluation({ uri: ORG_EVAL_URI });
    expect(res).toEqual({ ok: true, indexed: true });
    expect(mocks.deleteEvaluation).toHaveBeenCalledWith(
      {},
      { evaluation: { uri: ORG_EVAL_URI } },
      { repo: ORG },
    );
    expect(mocks.updateTag).toHaveBeenCalledWith(`evaluations:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledWith(`feed:${ORG}`);
    expect(mocks.updateTag).toHaveBeenCalledTimes(2);
  });

  it("reports unknown write outcomes as unknown without retrying", async () => {
    mocks.deleteEvaluation.mockRejectedValueOnce(new WriteOutcomeUnknownError("timed out", []));
    const res = await deleteEvaluation({ uri: EVAL_URI, subjectUris: [SUBJECT] });
    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(mocks.deleteEvaluation).toHaveBeenCalledTimes(1);
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });

  it("rejects deleting an evaluation when rate-limited without calling the SDK", async () => {
    mocks.withinRateLimit.mockResolvedValue(false);

    const res = await deleteEvaluation({ uri: EVAL_URI, subjectUris: [SUBJECT] });
    expect(res).toMatchObject({ ok: false, reason: "unavailable" });
    expect(mocks.withinRateLimit).toHaveBeenCalledWith(`write:evaluation:${USER}`, 30);
    expect(mocks.deleteEvaluation).not.toHaveBeenCalled();
  });
});
