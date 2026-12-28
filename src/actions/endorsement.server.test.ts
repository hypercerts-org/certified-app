import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkContext: vi.fn(),
  getIndexedEndorsement: vi.fn(),
  getIndexedEndorsements: vi.fn(),
  badgeAwardIndexed: vi.fn(),
  resolveAccountDid: vi.fn(),
  awardBadge: vi.fn(),
  deleteBadgeAward: vi.fn(),
  findEndorsementDefinition: vi.fn(),
  readRepositoryFor: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (...args: unknown[]) => mocks.isMember(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  sdkContext: (...args: unknown[]) => mocks.sdkContext(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({
  waitForIndex: (check: () => Promise<boolean>) => mocks.waitForIndex(check),
}));
vi.mock("@/server/hypercerts/queries", () => ({
  getIndexedEndorsement: (...args: unknown[]) => mocks.getIndexedEndorsement(...args),
  getIndexedEndorsements: (...args: unknown[]) => mocks.getIndexedEndorsements(...args),
  badgeAwardIndexed: (...args: unknown[]) => mocks.badgeAwardIndexed(...args),
}));
vi.mock("@/server/hypercerts/write/resolve-target", () => ({
  resolveAccountDid: (...args: unknown[]) => mocks.resolveAccountDid(...args),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/badge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/badge")>()),
  awardBadge: (...args: unknown[]) => mocks.awardBadge(...args),
  deleteBadgeAward: (...args: unknown[]) => mocks.deleteBadgeAward(...args),
}));
vi.mock("@/server/hypercerts/write/repo-reads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/repo-reads")>()),
  findEndorsementDefinition: (...args: unknown[]) => mocks.findEndorsementDefinition(...args),
  readRepositoryFor: (...args: unknown[]) => mocks.readRepositoryFor(...args),
}));

import { endorse, endorseFromWorkspace, revokeEndorsement, unendorse } from "./endorsement";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const SUBJECT = "did:plc:subj11111111111111111111";
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
  mocks.resolveAccountDid.mockResolvedValue(SUBJECT);
  mocks.getIndexedEndorsement.mockResolvedValue(null);
  mocks.getIndexedEndorsements.mockResolvedValue([]);
  mocks.readRepositoryFor.mockResolvedValue({ did: USER, getRecord: vi.fn(async () => null) });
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
  mocks.deleteBadgeAward.mockResolvedValue(undefined);
  mocks.waitForIndex.mockResolvedValue(true);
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
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        `badges:${USER}`,
        `endorsements:${USER}`,
        `feed:${USER}`,
        `endorsements:${SUBJECT}`,
        `feed:${SUBJECT}`,
      ]),
    );
  });

  it("reuses an existing Endorsement definition URI and routes organization writes via CGS", async () => {
    const orgDef = `at://${ORG}/app.certified.badge.definition/orgdef`;
    mocks.findEndorsementDefinition.mockResolvedValueOnce(orgDef);

    const result = await endorse({ repo: ORG, subject: SUBJECT });

    expect(result.ok).toBe(true);
    expect(mocks.awardBadge).toHaveBeenCalledWith(
      expect.anything(),
      { definition: { uri: orgDef }, subject: { did: SUBJECT } },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toContain(`badge:${orgDef}`);
  });

  it("returns an already-indexed endorsement without writing a duplicate", async () => {
    const existing = { uri: `at://${USER}/app.certified.badge.award/already`, cid: "bafyold" };
    mocks.getIndexedEndorsement.mockResolvedValueOnce(existing);

    const result = await endorse({ repo: USER, subject: SUBJECT });

    expect(result).toEqual({ ok: true, endorsement: existing, indexed: true });
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("refuses self-endorsement before checking the index or writing", async () => {
    expect(await endorse({ repo: USER, subject: USER })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.getIndexedEndorsement).not.toHaveBeenCalled();
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("fails closed when the pre-write index check fails", async () => {
    mocks.getIndexedEndorsement.mockRejectedValueOnce(new Error("API timeout"));
    expect(await endorse({ repo: USER, subject: SUBJECT })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("reports WriteOutcomeUnknownError as unknown and 403 as forbidden", async () => {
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
  it("deletes both client-known and indexed awards and expires endorsement tags", async () => {
    const knownUri = `at://${USER}/app.certified.badge.award/known1`;
    const indexedUri = `at://${USER}/app.certified.badge.award/indexed2`;
    mocks.getIndexedEndorsements.mockResolvedValueOnce([{ uri: indexedUri, cid: "bafy2" }]);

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
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`badges:${USER}`, `endorsements:${USER}`, `endorsements:${SUBJECT}`]),
    );
  });

  it("rejects URIs belonging to another repo or a non-award collection", async () => {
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

  it("fails closed on index outage when no client URI is known", async () => {
    mocks.getIndexedEndorsements.mockRejectedValueOnce(new Error("API timeout"));
    expect(await unendorse({ repo: USER, subject: SUBJECT, uris: [] })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.deleteBadgeAward).not.toHaveBeenCalled();
  });

  it("still revokes a client-known award URI during an index outage", async () => {
    const known = `at://${USER}/app.certified.badge.award/known1`;
    mocks.getIndexedEndorsements.mockRejectedValueOnce(new Error("API timeout"));

    const result = await unendorse({ repo: USER, subject: SUBJECT, uris: [known] });

    expect(result).toMatchObject({ ok: true, endorsement: null });
    expect(mocks.deleteBadgeAward).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { award: { uri: known } },
      undefined,
    );
  });

  it("maps CGS forbidden and WriteOutcomeUnknownError delete errors", async () => {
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
});

describe("endorseFromWorkspace & revokeEndorsement", () => {
  it("endorses with an optional note and rejects duplicates or self-endorsement", async () => {
    const ok = await endorseFromWorkspace(USER, {
      target: "@alice.bsky.social",
      note: "Trusted collaborator",
    });
    expect(ok.ok).toBe(true);
    expect(mocks.awardBadge).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ subject: { did: SUBJECT }, note: "Trusted collaborator" }),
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

    mocks.resolveAccountDid.mockResolvedValueOnce(USER);
    expect(await endorseFromWorkspace(USER, { target: "@me.bsky.social" })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("fails closed when the workspace duplicate check fails", async () => {
    mocks.getIndexedEndorsement.mockRejectedValueOnce(new Error("API timeout"));
    expect(await endorseFromWorkspace(USER, { target: "@alice.bsky.social" })).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("revokes a specific award belonging to repo and refuses cross-repo URIs", async () => {
    expect(
      await revokeEndorsement(USER, {
        awardUri: `at://${ORG}/app.certified.badge.award/other`,
        subjectDid: SUBJECT,
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.deleteBadgeAward).not.toHaveBeenCalled();

    const awardUri = `at://${USER}/app.certified.badge.award/awd9`;
    const res = await revokeEndorsement(USER, { awardUri, subjectDid: SUBJECT });
    expect(res).toEqual({ ok: true, endorsement: null, indexed: true });
    expect(mocks.deleteBadgeAward).toHaveBeenCalledWith(
      expect.anything(),
      { award: { uri: awardUri } },
      undefined,
    );
  });
});
