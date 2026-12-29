import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  WriteOutcomeUnknownError,
  WriteRejectedError,
  WriteResultMismatchError,
} from "@hypercerts-org/sdk/badge";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tooFast } from "@/server/hypercerts/write/write-messages";

vi.mock("server-only", () => ({}));

const mocks = {
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  mayPublish: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  createBadgeDefinition: vi.fn(),
  awardBadge: vi.fn(),
  respondToBadgeAward: vi.fn(),
  badgeDefinitionIndexed: vi.fn(),
  badgeAwardIndexed: vi.fn(),
  getIndexedBadgeAwardResponse: vi.fn(),
  resolveAwardSubject: vi.fn(),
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
  badgeDefinitionIndexed: (...args: unknown[]) => mocks.badgeDefinitionIndexed(...args),
  badgeAwardIndexed: (...args: unknown[]) => mocks.badgeAwardIndexed(...args),
  getIndexedBadgeAwardResponse: (...args: unknown[]) => mocks.getIndexedBadgeAwardResponse(...args),
}));
vi.mock("@/server/hypercerts/write/resolve-target", () => ({
  resolveAwardSubject: (...args: unknown[]) => mocks.resolveAwardSubject(...args),
}));
vi.mock("@hypercerts-org/sdk/badge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@hypercerts-org/sdk/badge")>();
  return {
    ...actual,
    createBadgeDefinition: (...args: unknown[]) => mocks.createBadgeDefinition(...args),
    awardBadge: (...args: unknown[]) => mocks.awardBadge(...args),
    respondToBadgeAward: (...args: unknown[]) => mocks.respondToBadgeAward(...args),
  };
});

const { respondToBadge, createBadge, awardBadgeToSubjects } = await import("./badge");

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const SUBJECT = "did:plc:subj11111111111111111111";
const DEF_URI = `at://${USER}/app.certified.badge.definition/def1`;
const AWARD_URI = `at://${ORG}/app.certified.badge.award/awd1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.mayPublish.mockResolvedValue(true);
  mocks.withinRateLimit.mockResolvedValue(true);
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
  it("writes an accepted/rejected response via SDK and expires badge + actor + definition tags", async () => {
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
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `badges:${USER}`,
      `endorsements:${USER}`,
      `feed:${USER}`,
      `badge:${DEF_URI}`,
    ]);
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
  it("restricts allowedIssuers to repo by default and omits it for anyone", async () => {
    const form = new FormData();
    form.set("title", "Verified Steward");
    form.set("badgeType", "verification");
    form.set("description", "Confirmed land steward.");
    form.set("issuerPolicy", "self");

    const res = await createBadge(ORG, form);
    expect(res).toMatchObject({ ok: true, uri: DEF_URI, indexed: true });
    expect(mocks.createBadgeDefinition).toHaveBeenCalledWith(
      expect.anything(),
      {
        title: "Verified Steward",
        badgeType: "verification",
        description: "Confirmed land steward.",
        icon: undefined,
        allowedIssuers: [ORG],
      },
      { repo: ORG },
    );

    form.set("issuerPolicy", "anyone");
    await createBadge(USER, form);
    expect(mocks.createBadgeDefinition).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ allowedIssuers: undefined }),
      undefined,
    );
  });

  it("rejects SVG, spoofed MIME headers, and oversized icons before calling SDK", async () => {
    const svg = new FormData();
    svg.set("title", "Test");
    svg.set("badgeType", "recognition");
    svg.set("icon", new File(["<svg></svg>"], "bad.svg", { type: "image/svg+xml" }));
    expect(await createBadge(USER, svg)).toMatchObject({ ok: false, reason: "invalid" });

    const spoofed = new FormData();
    spoofed.set("title", "Test");
    spoofed.set("badgeType", "recognition");
    spoofed.set("icon", new File(["not really a png"], "fake.png", { type: "image/png" }));
    expect(await createBadge(USER, spoofed)).toMatchObject({ ok: false, reason: "invalid" });

    const tooBig = new FormData();
    tooBig.set("title", "Test");
    tooBig.set("badgeType", "recognition");
    tooBig.set("icon", new File([new Uint8Array(1_048_577)], "big.png", { type: "image/png" }));
    expect(await createBadge(USER, tooBig)).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.createBadgeDefinition).not.toHaveBeenCalled();
  });

  it("accepts a real PNG icon after magic-byte verification", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const form = new FormData();
    form.set("title", "Verified");
    form.set("badgeType", "verification");
    form.set("icon", new File([pngBytes], "badge.png", { type: "image/png" }));
    const res = await createBadge(USER, form);
    expect(res).toMatchObject({ ok: true, uri: DEF_URI });
    expect(mocks.createBadgeDefinition).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ icon: expect.any(Blob) }),
      undefined,
    );
  });
});

describe("awardBadgeToSubjects", () => {
  it("awards a badge to a resolved account with note, url, and validUntil", async () => {
    const res = await awardBadgeToSubjects(USER, {
      definitionUri: DEF_URI,
      subjects: ["@alice.bsky.social"],
      note: "Great work",
      url: "https://example.org/report",
      validUntil: "2027-06-01",
    });

    expect(res).toEqual({ ok: true, count: 1, uris: [AWARD_URI], indexed: true });
    expect(mocks.awardBadge).toHaveBeenCalledWith(
      expect.anything(),
      {
        definition: { uri: DEF_URI },
        subject: { did: SUBJECT },
        note: "Great work",
        url: "https://example.org/report",
        validUntil: "2027-06-01T23:59:59Z",
      },
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toContain(`badges:${SUBJECT}`);
    expect(mocks.updateTag.mock.calls.flat()).toContain(`badge:${DEF_URI}`);
  });

  // A batch writes a record per recipient, which one call must not hide.
  it("counts each recipient against the award limit, before writing any", async () => {
    const other = "did:plc:other1111111111111111111";
    mocks.resolveAwardSubject.mockImplementation(async (did: string) => ({ did }));
    mocks.withinRateLimit.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(
      await awardBadgeToSubjects(USER, { definitionUri: DEF_URI, subjects: [SUBJECT, other] }),
    ).toEqual(tooFast());
    expect(mocks.withinRateLimit).toHaveBeenLastCalledWith(`write:badge-award:${USER}`, 400, 2);
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("writes once per recipient, even when two entries name the same one", async () => {
    const other = "did:plc:other1111111111111111111";
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) =>
      raw === "bob" ? { did: other } : { did: SUBJECT },
    );

    const res = await awardBadgeToSubjects(USER, {
      definitionUri: DEF_URI,
      subjects: ["alice", SUBJECT, "bob", " alice "],
    });

    expect(res).toMatchObject({ ok: true, count: 2 });
    expect(mocks.awardBadge.mock.calls.map((call) => call[1].subject)).toEqual([
      { did: SUBJECT },
      { did: other },
    ]);
  });

  it("writes nothing when any recipient can't be found", async () => {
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

  it("rejects an empty or oversized batch (>200) and accepts batches up to 200", async () => {
    expect(
      await awardBadgeToSubjects(USER, { definitionUri: DEF_URI, subjects: [" "] }),
    ).toMatchObject({ ok: false, message: "Add at least one recipient." });
    const many = Array.from({ length: 201 }, (_, i) => `user${i}`);
    expect(
      await awardBadgeToSubjects(USER, { definitionUri: DEF_URI, subjects: many }),
    ).toMatchObject({
      ok: false,
      reason: "invalid",
      message: "You can award up to 200 recipients at once.",
    });
    expect(mocks.awardBadge).not.toHaveBeenCalled();

    const allowedBatch = Array.from({ length: 51 }, (_, i) => `user${i}`);
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) => ({
      did: `did:plc:${raw.padEnd(24, "a")}`,
    }));
    const ok = await awardBadgeToSubjects(USER, {
      definitionUri: DEF_URI,
      subjects: allowedBatch,
    });
    expect(ok).toMatchObject({ ok: true, count: 51 });
    expect(mocks.awardBadge).toHaveBeenCalledTimes(51);
  });

  it("rejects non-http(s) links and reports 403 as forbidden", async () => {
    expect(
      await awardBadgeToSubjects(USER, {
        definitionUri: DEF_URI,
        subjects: [SUBJECT],
        url: "javascript:alert(1)",
      }),
    ).toMatchObject({ ok: false, reason: "invalid" });

    mocks.awardBadge.mockRejectedValueOnce(
      new WriteRejectedError("awardBadge", [], { status: 403, code: "Forbidden" }),
    );
    expect(
      await awardBadgeToSubjects(USER, { definitionUri: DEF_URI, subjects: [SUBJECT] }),
    ).toMatchObject({ ok: false, reason: "forbidden" });
  });

  it("says how many were awarded when a later write fails", async () => {
    const other = "did:plc:other1111111111111111111";
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) =>
      raw === "bob" ? { did: other } : { did: SUBJECT },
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
    // The award that was written shows on reload, so a retry won't duplicate it.
    expect(mocks.updateTag).toHaveBeenCalledWith(`badges:${SUBJECT}`);
  });

  it("rejects badge actions when rate-limited without calling the SDK", async () => {
    mocks.withinRateLimit.mockResolvedValue(false);

    expect(await respondToBadge(USER, { awardUri: AWARD_URI, response: "accepted" })).toEqual(
      tooFast(),
    );

    const form = new FormData();
    form.set("title", "Verified Steward");
    form.set("badgeType", "verification");
    expect(await createBadge(USER, form)).toEqual(tooFast());

    expect(
      await awardBadgeToSubjects(USER, { definitionUri: DEF_URI, subjects: [SUBJECT] }),
    ).toEqual(tooFast());

    expect(mocks.withinRateLimit).toHaveBeenCalledWith(`write:badge:${USER}`, 30);
    expect(mocks.respondToBadgeAward).not.toHaveBeenCalled();
    expect(mocks.createBadgeDefinition).not.toHaveBeenCalled();
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });
});
