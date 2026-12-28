import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  mayPublish: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  getIndexedEndorsement: vi.fn(),
  getIndexedEndorsements: vi.fn(),
  badgeAwardIndexed: vi.fn(),
  getIndexedBadgeAwardResponse: vi.fn(),
  resolveAccountDid: vi.fn(),
  awardBadge: vi.fn(),
  deleteBadgeAward: vi.fn(),
  respondToBadgeAward: vi.fn(),
  findEndorsementDefinition: vi.fn(),
  readRepositoryFor: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  withinRateLimit: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
};

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/valkey", () => ({
  withinRateLimit: (...args: unknown[]) => mocks.withinRateLimit(...args),
}));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (...args: unknown[]) => mocks.mayPublish(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getIndexedEndorsement: (...args: unknown[]) => mocks.getIndexedEndorsement(...args),
  getIndexedEndorsements: (...args: unknown[]) => mocks.getIndexedEndorsements(...args),
  badgeAwardIndexed: (...args: unknown[]) => mocks.badgeAwardIndexed(...args),
  getIndexedBadgeAwardResponse: (...args: unknown[]) => mocks.getIndexedBadgeAwardResponse(...args),
}));
vi.mock("@/server/hypercerts/write/resolve-target", () => ({
  resolveAccountDid: (...args: unknown[]) => mocks.resolveAccountDid(...args),
}));
vi.mock("@/server/external/identity", () => ({ safeFetch: fetch }));
vi.mock("@hypercerts-org/sdk/badge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/badge")>();
  return {
    ...actual,
    awardBadge: (...args: unknown[]) => mocks.awardBadge(...args),
    deleteBadgeAward: (...args: unknown[]) => mocks.deleteBadgeAward(...args),
    respondToBadgeAward: (...args: unknown[]) => mocks.respondToBadgeAward(...args),
  };
});
vi.mock("@/server/hypercerts/write/repo-reads", async (importOriginal) => ({
  awardedBadgeUri: (await importOriginal<typeof import("@/server/hypercerts/write/repo-reads")>())
    .awardedBadgeUri,
  findEndorsementDefinition: (...args: unknown[]) => mocks.findEndorsementDefinition(...args),
  readRepositoryFor: (...args: unknown[]) => mocks.readRepositoryFor(...args),
}));

const { endorse, unendorse, endorseFromWorkspace, revokeEndorsement } = await import(
  "./endorsement"
);

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const SUBJECT = "did:plc:subj11111111111111111111";
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;
const FAKE_REPO = { did: USER, getRecord: vi.fn(async () => null) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.mayPublish.mockResolvedValue(true);
  mocks.withinRateLimit.mockResolvedValue(true);
  mocks.resolveAccountDid.mockResolvedValue(SUBJECT);
  mocks.getIndexedEndorsement.mockResolvedValue(null);
  mocks.getIndexedEndorsements.mockResolvedValue([]);
  mocks.readRepositoryFor.mockResolvedValue(FAKE_REPO);
  mocks.findEndorsementDefinition.mockResolvedValue(null);
  mocks.awardBadge.mockResolvedValue({
    uri: `at://${USER}/app.certified.badge.award/new1`,
    cid: "bafynew",
    definition: {
      uri: `at://${USER}/app.certified.badge.definition/def1`,
      cid: "bafydef",
      created: true,
    },
  });
  mocks.respondToBadgeAward.mockResolvedValue({
    uri: `at://${USER}/app.certified.badge.response/r1`,
    cid: "bafyr",
  });
  mocks.deleteBadgeAward.mockResolvedValue(undefined);
  mocks.waitForIndex.mockImplementation(async () => true);
});

describe("endorse", () => {
  it("creates the Endorsement definition alongside the award on first endorsement", async () => {
    const result = await endorse({ repo: USER, subject: SUBJECT });

    expect(result).toEqual({
      ok: true,
      endorsement: { uri: `at://${USER}/app.certified.badge.award/new1`, cid: "bafynew" },
      indexed: true,
    });
    expect(mocks.awardBadge).toHaveBeenCalledWith(
      expect.anything(),
      {
        definition: { title: "Endorsement", badgeType: "endorsement" },
        subject: { did: SUBJECT },
      },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `badges:${USER}`,
      `endorsements:${USER}`,
      `feed:${USER}`,
      `endorsements:${SUBJECT}`,
      `feed:${SUBJECT}`,
    ]);
  });

  it("reuses the existing Endorsement definition URI on subsequent endorsements", async () => {
    const existingDef = `at://${USER}/app.certified.badge.definition/existing1`;
    mocks.findEndorsementDefinition.mockResolvedValue(existingDef);

    const result = await endorse({ repo: USER, subject: SUBJECT });

    expect(result.ok).toBe(true);
    expect(mocks.awardBadge).toHaveBeenCalledWith(
      expect.anything(),
      {
        definition: { uri: existingDef },
        subject: { did: SUBJECT },
      },
      undefined,
    );
  });

  it("routes organization endorsements through CGS using WriteOptions.repo", async () => {
    const orgDef = `at://${ORG}/app.certified.badge.definition/orgdef`;
    mocks.findEndorsementDefinition.mockResolvedValue(orgDef);

    await endorse({ repo: ORG, subject: SUBJECT });

    expect(mocks.mayPublish).toHaveBeenCalledWith(FAKE_SESSION, ORG);
    expect(mocks.readRepositoryFor).toHaveBeenCalledWith(FAKE_SESSION, ORG);
    expect(mocks.awardBadge).toHaveBeenCalledWith(
      expect.anything(),
      { definition: { uri: orgDef }, subject: { did: SUBJECT } },
      { repo: ORG },
    );
  });

  it("returns the indexed endorsement instead of writing a duplicate", async () => {
    const existing = { uri: `at://${USER}/app.certified.badge.award/already`, cid: "bafyold" };
    mocks.getIndexedEndorsement.mockResolvedValue(existing);

    const result = await endorse({ repo: USER, subject: SUBJECT });

    expect(result).toEqual({ ok: true, endorsement: existing, indexed: true });
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("refuses self-endorsement, invalid DIDs, and signed-out callers", async () => {
    expect(await endorse({ repo: USER, subject: USER })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(await endorse({ repo: USER, subject: "not-a-did" })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    mocks.getOAuthSession.mockResolvedValue(null);
    expect(await endorse({ repo: USER, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "signed-out",
    });
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("reports WriteOutcomeUnknownError as unknown, never as failure", async () => {
    mocks.awardBadge.mockRejectedValueOnce(
      new WriteOutcomeUnknownError("awardBadge", [], { cause: new Error("timeout") }),
    );
    expect(await endorse({ repo: USER, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unknown",
    });

    mocks.awardBadge.mockRejectedValueOnce(
      new WriteRejectedError("awardBadge", [], { status: 403, code: "Forbidden" }),
    );
    expect(await endorse({ repo: USER, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "forbidden",
    });
  });
});

describe("unendorse", () => {
  it("deletes both client-known and indexed awards via SDK deleteBadgeAward, waits for index, and expires tags", async () => {
    const knownUri = `at://${USER}/app.certified.badge.award/known1`;
    const indexedUri = `at://${USER}/app.certified.badge.award/indexed2`;
    mocks.getIndexedEndorsements.mockResolvedValue([{ uri: indexedUri, cid: "bafy2" }]);

    const result = await unendorse({ repo: USER, subject: SUBJECT, uris: [knownUri] });

    expect(result).toEqual({ ok: true, endorsement: null, indexed: true });
    expect(mocks.deleteBadgeAward).toHaveBeenCalledTimes(2);
    expect(mocks.deleteBadgeAward).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      { award: { uri: knownUri } },
      undefined,
    );
    expect(mocks.deleteBadgeAward).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      { award: { uri: indexedUri } },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `badges:${USER}`,
      `endorsements:${USER}`,
      `feed:${USER}`,
      `endorsements:${SUBJECT}`,
      `feed:${SUBJECT}`,
    ]);
  });

  it("rejects URIs belonging to another account or another collection", async () => {
    expect(
      await unendorse({
        repo: USER,
        subject: SUBJECT,
        uris: [`at://${ORG}/app.certified.badge.award/other`],
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(
      await unendorse({
        repo: USER,
        subject: SUBJECT,
        uris: [`at://${USER}/org.hypercerts.claim.activity/not-an-award`],
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.deleteBadgeAward).not.toHaveBeenCalled();
  });

  it("maps CGS forbidden and unknown delete errors accurately", async () => {
    const uri = `at://${ORG}/app.certified.badge.award/a1`;
    mocks.deleteBadgeAward.mockRejectedValueOnce(
      new WriteRejectedError("no", [], { status: 403, code: "Forbidden" }),
    );
    const forbidden = await unendorse({ repo: ORG, subject: SUBJECT, uris: [uri] });
    expect(forbidden).toMatchObject({ ok: false, reason: "forbidden" });
    if (!forbidden.ok) expect(forbidden.message).toContain("admins and owners");

    mocks.deleteBadgeAward.mockRejectedValueOnce(new WriteOutcomeUnknownError("502", []));
    expect(await unendorse({ repo: ORG, subject: SUBJECT, uris: [uri] })).toMatchObject({
      ok: false,
      reason: "unknown",
    });
  });

  it("fails closed when the pre-write or pre-delete index check fails instead of duplicating or claiming success", async () => {
    mocks.getIndexedEndorsement.mockRejectedValueOnce(new Error("API timeout"));
    expect(await endorse({ repo: USER, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.awardBadge).not.toHaveBeenCalled();

    mocks.getIndexedEndorsement.mockRejectedValueOnce(new Error("API timeout"));
    expect(await endorseFromWorkspace(USER, { target: "@alice.bsky.social" })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.awardBadge).not.toHaveBeenCalled();

    mocks.getIndexedEndorsements.mockRejectedValueOnce(new Error("API timeout"));
    expect(await unendorse({ repo: USER, subject: SUBJECT, uris: [] })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.deleteBadgeAward).not.toHaveBeenCalled();
  });

  // Deleting a record the browser named can't duplicate anything, so an outage mustn't stop it.
  it("still revokes a known endorsement while the index is down", async () => {
    const known = `at://${USER}/app.certified.badge.award/known1`;
    mocks.getIndexedEndorsements.mockRejectedValueOnce(new Error("API timeout"));
    expect(await unendorse({ repo: USER, subject: SUBJECT, uris: [known] })).toMatchObject({
      ok: true,
      endorsement: null,
    });
    expect(mocks.deleteBadgeAward).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { award: { uri: known } },
      undefined,
    );
  });
});

describe("workspace endorsement actions", () => {
  it("endorses from workspace with an optional note and rejects duplicates", async () => {
    const res = await endorseFromWorkspace(USER, {
      target: "@alice.bsky.social",
      note: "Trusted collaborator",
    });
    expect(res.ok).toBe(true);
    expect(mocks.awardBadge).toHaveBeenCalledWith(
      expect.anything(),
      {
        definition: { title: "Endorsement", badgeType: "endorsement" },
        subject: { did: SUBJECT },
        note: "Trusted collaborator",
      },
      undefined,
    );

    mocks.getIndexedEndorsement.mockResolvedValueOnce({
      uri: `at://${USER}/app.certified.badge.award/dup`,
      cid: "bafydup",
    });
    expect(await endorseFromWorkspace(USER, { target: "@alice.bsky.social" })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("refuses malformed arguments from the browser", async () => {
    const award = `at://${USER}/app.certified.badge.award/a1`;
    const refused = (message: string) => ({ ok: false, reason: "invalid", message });
    const endorseRefused = refused("This account can't be endorsed.");
    const revokeRefused = refused("This endorsement couldn't be revoked.");
    expect(await endorseFromWorkspace(USER, { target: 1 as never })).toEqual(endorseRefused);
    expect(await endorseFromWorkspace(USER, { target: "a", note: 1 as never })).toEqual(
      endorseRefused,
    );
    expect(await endorseFromWorkspace(USER, null as never)).toEqual(endorseRefused);
    expect(await revokeEndorsement(USER, { awardUri: award, subjectDid: "x" })).toEqual(
      revokeRefused,
    );
    expect(await revokeEndorsement(USER, { awardUri: "x", subjectDid: SUBJECT })).toEqual(
      revokeRefused,
    );
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(await unendorse({ repo: USER, subject: SUBJECT, uris: Array(6).fill(award) })).toEqual(
      revokeRefused,
    );
    expect(await unendorse({ repo: USER, subject: SUBJECT, uris: [1 as never] })).toEqual(
      revokeRefused,
    );
    expect(mocks.deleteBadgeAward).not.toHaveBeenCalled();
  });

  it("revokes a specific given endorsement award via SDK deleteBadgeAward", async () => {
    const awardUri = `at://${USER}/app.certified.badge.award/awd9`;
    const res = await revokeEndorsement(USER, { awardUri, subjectDid: SUBJECT });
    expect(res).toEqual({ ok: true, endorsement: null, indexed: true });
    expect(mocks.deleteBadgeAward).toHaveBeenCalledWith(
      expect.anything(),
      { award: { uri: awardUri } },
      undefined,
    );
  });

  it("rejects endorsement writes when rate-limited without calling the SDK", async () => {
    mocks.withinRateLimit.mockResolvedValue(false);
    const awardUri = `at://${USER}/app.certified.badge.award/awd9`;

    expect(await endorse({ repo: USER, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(await unendorse({ repo: USER, subject: SUBJECT, uris: [awardUri] })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(await endorseFromWorkspace(USER, { target: "@alice.bsky.social" })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(await revokeEndorsement(USER, { awardUri, subjectDid: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.withinRateLimit).toHaveBeenCalledWith(`write:endorsement:${USER}`, 60);
    expect(mocks.awardBadge).not.toHaveBeenCalled();
    expect(mocks.deleteBadgeAward).not.toHaveBeenCalled();
  });
});
