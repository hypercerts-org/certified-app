import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  WriteOutcomeUnknownError,
  WriteRejectedError,
  WriteResultMismatchError,
} from "@hypercerts-org/sdk/badge";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  sdkContext: vi.fn(),
  createBadgeDefinition: vi.fn(),
  awardBadge: vi.fn(),
  respondToBadgeAward: vi.fn(),
  badgeDefinitionIndexed: vi.fn(),
  badgeAwardIndexed: vi.fn(),
  getIndexedBadgeAwardResponse: vi.fn(),
  resolveAwardSubject: vi.fn(),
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
  badgeDefinitionIndexed: (...args: unknown[]) => mocks.badgeDefinitionIndexed(...args),
  badgeAwardIndexed: (...args: unknown[]) => mocks.badgeAwardIndexed(...args),
  getIndexedBadgeAwardResponse: (...args: unknown[]) => mocks.getIndexedBadgeAwardResponse(...args),
}));
vi.mock("@/server/hypercerts/write/resolve-target", () => ({
  resolveAwardSubject: (...args: unknown[]) => mocks.resolveAwardSubject(...args),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/badge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/badge")>()),
  createBadgeDefinition: (...args: unknown[]) => mocks.createBadgeDefinition(...args),
  awardBadge: (...args: unknown[]) => mocks.awardBadge(...args),
  respondToBadgeAward: (...args: unknown[]) => mocks.respondToBadgeAward(...args),
}));

import { awardBadgeToSubjects, createBadge, respondToBadge } from "./badge";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const SUBJECT = "did:plc:subj11111111111111111111";
const OTHER = "did:plc:other1111111111111111111";
const DEF_URI = `at://${USER}/app.certified.badge.definition/def1`;
const AWARD_URI = `at://${ORG}/app.certified.badge.award/awd1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

function badgeForm(overrides: Record<string, string | File> = {}) {
  const form = new FormData();
  form.set("title", "Verified Steward");
  form.set("badgeType", "verification");
  form.set("description", "Confirmed land steward.");
  form.set("issuerPolicy", "self");
  for (const [k, v] of Object.entries(overrides)) form.set(k, v);
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
  mocks.waitForIndex.mockResolvedValue(true);
  mocks.createBadgeDefinition.mockResolvedValue({ uri: DEF_URI, cid: "bafydef" });
  mocks.awardBadge.mockResolvedValue({
    uri: AWARD_URI,
    cid: "bafyawd",
    definition: { uri: DEF_URI, cid: "bafydef", created: false },
  });
  mocks.respondToBadgeAward.mockResolvedValue({
    uri: `at://${USER}/app.certified.badge.response/r1`,
    cid: "bafyr",
  });
  mocks.resolveAwardSubject.mockResolvedValue({ did: SUBJECT });
});

describe("respondToBadge", () => {
  it("writes a response and expires actor, endorsement, feed, and definition tags", async () => {
    const result = await respondToBadge(USER, {
      awardUri: AWARD_URI,
      badgeUri: DEF_URI,
      response: "accepted",
    });

    expect(result).toEqual({ ok: true, response: "accepted", indexed: true });
    expect(mocks.respondToBadgeAward).toHaveBeenCalledWith(
      expect.anything(),
      { award: { uri: AWARD_URI }, response: "accepted" },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        `badges:${USER}`,
        `endorsements:${USER}`,
        `feed:${USER}`,
        `badge:${DEF_URI}`,
      ]),
    );
  });

  it("routes organization responses through CGS with WriteOptions.repo", async () => {
    await respondToBadge(ORG, { awardUri: AWARD_URI, response: "rejected" });
    expect(mocks.respondToBadgeAward).toHaveBeenCalledWith(
      expect.anything(),
      { award: { uri: AWARD_URI }, response: "rejected" },
      { repo: ORG },
    );
  });

  it("reports WriteOutcomeUnknownError and WriteResultMismatchError as unknown", async () => {
    mocks.respondToBadgeAward.mockRejectedValueOnce(
      new WriteOutcomeUnknownError("respondToBadgeAward", []),
    );
    expect(await respondToBadge(USER, { awardUri: AWARD_URI, response: "accepted" })).toMatchObject(
      { ok: false, reason: "unknown" },
    );

    mocks.respondToBadgeAward.mockRejectedValueOnce(
      new WriteResultMismatchError("respondToBadgeAward", [], []),
    );
    expect(await respondToBadge(USER, { awardUri: AWARD_URI, response: "accepted" })).toMatchObject(
      { ok: false, reason: "unknown" },
    );
  });
});

describe("createBadge", () => {
  it("sets allowedIssuers to [repo] for self policy and omits it for anyone policy", async () => {
    const selfRes = await createBadge(ORG, badgeForm({ issuerPolicy: "self" }));
    expect(selfRes).toMatchObject({ ok: true, uri: DEF_URI, indexed: true });
    expect(mocks.createBadgeDefinition).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ allowedIssuers: [ORG] }),
      { repo: ORG },
    );

    await createBadge(USER, badgeForm({ issuerPolicy: "anyone" }));
    expect(mocks.createBadgeDefinition).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ allowedIssuers: undefined }),
      undefined,
    );
  });

  it("rejects SVG, spoofed-MIME, and oversized (>1 MB) icons before calling the SDK", async () => {
    expect(
      await createBadge(
        USER,
        badgeForm({ icon: new File(["<svg></svg>"], "bad.svg", { type: "image/svg+xml" }) }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      await createBadge(
        USER,
        badgeForm({ icon: new File(["not really a png"], "fake.png", { type: "image/png" }) }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(
      await createBadge(
        USER,
        badgeForm({
          icon: new File([new Uint8Array(1_048_577)], "big.png", { type: "image/png" }),
        }),
      ),
    ).toMatchObject({ ok: false, reason: "invalid" });

    expect(mocks.createBadgeDefinition).not.toHaveBeenCalled();
  });

  it("accepts a real PNG icon after magic-byte verification", async () => {
    const res = await createBadge(
      USER,
      badgeForm({ icon: new File([PNG_BYTES], "badge.png", { type: "image/png" }) }),
    );
    expect(res).toMatchObject({ ok: true, uri: DEF_URI });
    expect(mocks.createBadgeDefinition).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ icon: expect.any(Blob) }),
      undefined,
    );
  });
});

describe("awardBadgeToSubjects", () => {
  it("deduplicates recipients across handles, DIDs, and whitespace before writing", async () => {
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) =>
      raw === "bob" ? { did: OTHER } : { did: SUBJECT },
    );

    const res = await awardBadgeToSubjects(USER, {
      definitionUri: DEF_URI,
      subjects: ["alice", SUBJECT, "bob", " alice "],
    });

    expect(res).toMatchObject({ ok: true, count: 2 });
    expect(mocks.awardBadge.mock.calls.map((call) => call[1].subject)).toEqual([
      { did: SUBJECT },
      { did: OTHER },
    ]);
  });

  it("fails before writing any award when any recipient cannot be resolved", async () => {
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) =>
      raw === "nobody" ? null : { did: SUBJECT },
    );

    const res = await awardBadgeToSubjects(USER, {
      definitionUri: DEF_URI,
      subjects: ["alice", "nobody"],
    });

    expect(res).toMatchObject({ ok: false, reason: "invalid", unresolved: ["nobody"] });
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("enforces the 200-recipient batch cap while allowing batches over 50", async () => {
    const tooMany = Array.from({ length: 201 }, (_, i) => `user${i}`);
    expect(
      await awardBadgeToSubjects(USER, { definitionUri: DEF_URI, subjects: tooMany }),
    ).toMatchObject({
      ok: false,
      reason: "invalid",
      message: "You can award up to 200 recipients at once.",
    });
    expect(mocks.awardBadge).not.toHaveBeenCalled();

    const batch51 = Array.from({ length: 51 }, (_, i) => `user${i}`);
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) => ({
      did: `did:plc:${raw.padEnd(24, "a")}`,
    }));
    const ok = await awardBadgeToSubjects(USER, { definitionUri: DEF_URI, subjects: batch51 });
    expect(ok).toMatchObject({ ok: true, count: 51 });
    expect(mocks.awardBadge).toHaveBeenCalledTimes(51);
  });

  it("rejects javascript: URLs and maps 403 SDK rejections to forbidden", async () => {
    expect(
      await awardBadgeToSubjects(USER, {
        definitionUri: DEF_URI,
        subjects: [SUBJECT],
        url: "javascript:alert(1)",
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.awardBadge).not.toHaveBeenCalled();

    mocks.awardBadge.mockRejectedValueOnce(
      new WriteRejectedError("awardBadge", [], { status: 403, code: "Forbidden" }),
    );
    expect(
      await awardBadgeToSubjects(USER, { definitionUri: DEF_URI, subjects: [SUBJECT] }),
    ).toMatchObject({ ok: false, reason: "forbidden" });
  });

  it("returns unknown with the written count and invalidates partial tags when a later write fails", async () => {
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) =>
      raw === "bob" ? { did: OTHER } : { did: SUBJECT },
    );
    mocks.awardBadge
      .mockResolvedValueOnce({ uri: AWARD_URI, cid: "bafyawd" })
      .mockRejectedValueOnce(new Error("network"));

    const res = await awardBadgeToSubjects(USER, {
      definitionUri: DEF_URI,
      subjects: ["alice", "bob"],
    });

    expect(res).toMatchObject({ ok: false, reason: "unknown" });
    expect(res.ok === false && res.message).toMatch(/^Awarded 1 before an error/);
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`badges:${SUBJECT}`, `badge:${DEF_URI}`]),
    );
  });
});
