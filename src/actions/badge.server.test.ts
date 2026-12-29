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
  resolveAccountDid: vi.fn(),
  resolveAwardSubject: vi.fn(),
  waitForIndex: vi.fn(),
  updateTag: vi.fn(),
  countInWindow: vi.fn<(...args: unknown[]) => Promise<number>>(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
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
  resolveAccountDid: (...args: unknown[]) => mocks.resolveAccountDid(...args),
  resolveAwardSubject: (...args: unknown[]) => mocks.resolveAwardSubject(...args),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@hypercerts-org/sdk/badge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk/badge")>()),
  createBadgeDefinition: (...args: unknown[]) => mocks.createBadgeDefinition(...args),
  awardBadge: (...args: unknown[]) => mocks.awardBadge(...args),
  respondToBadgeAward: (...args: unknown[]) => mocks.respondToBadgeAward(...args),
}));

import { tooFast } from "@/server/hypercerts/write/write-messages";
import {
  awardBadgeToSubjects,
  createBadge,
  type NewAwards,
  type NewBadge,
  respondToBadge,
} from "./badge";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";
const SUBJECT = "did:plc:subj11111111111111111111";
const OTHER = "did:plc:other1111111111111111111";
const DEF_URI = `at://${USER}/app.certified.badge.definition/def1`;
const AWARD_URI = `at://${ORG}/app.certified.badge.award/awd1`;
const FAKE_SESSION = { did: USER, fetchHandler: vi.fn() } as unknown as OAuthSession;

const badge = (overrides: Partial<NewBadge> = {}): NewBadge => ({
  title: "Verified Steward",
  badgeType: "verification",
  description: "",
  icon: null,
  allowedIssuers: null,
  ...overrides,
});
const award = (subjects: string[], overrides: Partial<NewAwards> = {}, repo = USER) =>
  awardBadgeToSubjects(repo, {
    definitionUri: DEF_URI,
    subjects,
    note: "",
    url: "",
    validUntil: "",
    ...overrides,
  });
const WRITES = [mocks.respondToBadgeAward, mocks.createBadgeDefinition, mocks.awardBadge];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.sdkContext.mockResolvedValue({});
  mocks.countInWindow.mockResolvedValue(1);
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
  it("uses the explicit account for both the write and refresh even with extra input fields", async () => {
    const input = { repo: ORG, awardUri: AWARD_URI, response: "accepted" as const };
    expect(await respondToBadge(USER, input)).toMatchObject({ ok: true });
    expect(mocks.respondToBadgeAward).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      undefined,
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `badges:${USER}`,
      `endorsements:${USER}`,
      `feed:${USER}`,
    ]);
  });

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

  it("expires the badges of the account that made the badge, when that is another", async () => {
    const badgeUri = `at://${OTHER}/app.certified.badge.definition/def2`;
    await respondToBadge(USER, { awardUri: AWARD_URI, badgeUri, response: "accepted" });
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      expect.arrayContaining([`badge:${badgeUri}`, `badges:${OTHER}`]),
    );
  });

  it.each([
    ["a response that is neither", { awardUri: AWARD_URI, response: "maybe" as "accepted" }],
    ["a URI of no award", { awardUri: DEF_URI, response: "accepted" as const }],
    [
      "a URI of no badge",
      { awardUri: AWARD_URI, badgeUri: AWARD_URI, response: "accepted" as const },
    ],
  ])("refuses %s before reading the session", async (_, input) => {
    expect(await respondToBadge(USER, input)).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });
});

describe("createBadge", () => {
  it("writes the badge as entered, trimmed, to the account it is for", async () => {
    const icon = new File([new Uint8Array(4)], "badge.png", { type: "image/png" });
    const res = await createBadge(
      ORG,
      badge({
        title: " Verified Steward ",
        badgeType: " verification ",
        description: " Confirmed land steward. ",
        icon,
      }),
    );

    expect(res).toMatchObject({ ok: true, uri: DEF_URI, indexed: true });
    expect(mocks.createBadgeDefinition).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      {
        title: "Verified Steward",
        badgeType: "verification",
        description: "Confirmed land steward.",
        icon,
      },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([`badges:${ORG}`, `feed:${ORG}`]);
  });

  // Who may award it is a promise the badge makes, so it must be stored:
  // left out, anyone may.
  it("stores the accounts that may award it, each resolved and once", async () => {
    mocks.resolveAccountDid.mockImplementation(async (entry: string) =>
      entry === "@alice.example" ? SUBJECT : entry,
    );
    await createBadge(USER, badge({ allowedIssuers: [USER, "@alice.example", SUBJECT] }));
    expect(mocks.createBadgeDefinition).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      {
        title: "Verified Steward",
        badgeType: "verification",
        allowedIssuers: [USER, SUBJECT],
      },
      undefined,
    );
  });

  it("names the account it can't find, at its field, and writes nothing", async () => {
    mocks.resolveAccountDid.mockImplementation(async (entry: string) =>
      entry === "nobody" ? null : entry,
    );
    expect(await createBadge(USER, badge({ allowedIssuers: [USER, "nobody"] }))).toMatchObject({
      ok: false,
      reason: "invalid",
      fields: { issuers: expect.stringContaining("nobody") },
    });
    expect(mocks.createBadgeDefinition).not.toHaveBeenCalled();
  });

  it.each([
    ["no issuers, when only some may award it", { allowedIssuers: [] }],
    ["over 100 issuers", { allowedIssuers: Array.from({ length: 101 }, () => USER) }],
    ["an icon that isn't a file", { icon: "badge.png" as unknown as Blob }],
  ])("refuses %s before reading the session", async (_, wrong) => {
    expect(await createBadge(USER, badge(wrong))).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });
});

describe("awardBadgeToSubjects", () => {
  it("writes the badge, recipient, note, link and last day it is valid", async () => {
    const res = await award(
      ["@alice.bsky.social"],
      { note: " Great work ", url: "example.org/report", validUntil: "2027-06-01" },
      ORG,
    );

    expect(res).toEqual({ ok: true, count: 1, uris: [AWARD_URI], indexed: true });
    expect(mocks.resolveAwardSubject.mock.calls[0]?.[0]).toBe("@alice.bsky.social");
    expect(mocks.awardBadge).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      {
        definition: { uri: DEF_URI },
        subject: { did: SUBJECT },
        note: "Great work",
        url: "https://example.org/report",
        // Valid through the end of that day.
        validUntil: "2027-06-01T23:59:59Z",
      },
      { repo: ORG },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `badge:${DEF_URI}`,
      `badges:${ORG}`,
      `endorsements:${ORG}`,
      `feed:${ORG}`,
      `badges:${USER}`,
      `badges:${SUBJECT}`,
      `endorsements:${SUBJECT}`,
      `feed:${SUBJECT}`,
    ]);
  });

  it("leaves out the note, link and last day when empty", async () => {
    await award([SUBJECT]);
    expect(mocks.awardBadge).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { definition: { uri: DEF_URI }, subject: { did: SUBJECT } },
      undefined,
    );
  });

  it("writes once per recipient, even when several entries name the same one", async () => {
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) =>
      raw === "bob" ? { did: OTHER } : { did: SUBJECT },
    );
    expect(await award(["alice", SUBJECT, "bob", " alice "])).toMatchObject({ ok: true, count: 2 });
    expect(mocks.awardBadge.mock.calls.map((call) => call[1].subject)).toEqual([
      { did: SUBJECT },
      { did: OTHER },
    ]);
  });

  it("writes nothing when any recipient can't be found, and names it", async () => {
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) =>
      raw === "nobody" ? null : { did: SUBJECT },
    );
    expect(await award(["alice", "nobody"])).toMatchObject({
      ok: false,
      reason: "invalid",
      message: expect.stringContaining("nobody"),
    });
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("awards up to 200 recipients at once", async () => {
    const batch = Array.from({ length: 200 }, (_, i) => `user${i}`);
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) => ({
      did: `did:plc:${raw.padEnd(24, "a")}`,
    }));
    expect(await award(batch)).toMatchObject({ ok: true, count: 200 });
    expect(mocks.awardBadge).toHaveBeenCalledTimes(200);
  });

  it.each([
    ["no recipients", [], {}],
    ["over 200 recipients", Array.from({ length: 201 }, (_, i) => `user${i}`), {}],
    ["a javascript: link", [SUBJECT], { url: "javascript:alert(1)" }],
    ["a last day that isn't a day", [SUBJECT], { validUntil: "June" }],
    ["a URI of no badge", [SUBJECT], { definitionUri: AWARD_URI }],
  ])("refuses %s before reading the session", async (_, subjects, wrong) => {
    expect(await award(subjects, wrong)).toMatchObject({ ok: false, reason: "invalid" });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });

  it("reports a refused award as forbidden", async () => {
    mocks.awardBadge.mockRejectedValueOnce(
      new WriteRejectedError("awardBadge", [], { status: 403, code: "Forbidden" }),
    );
    expect(await award([SUBJECT])).toMatchObject({ ok: false, reason: "forbidden" });
  });

  // Even a clean refusal leaves the batch half done: the ones that were
  // written must show on reload, or a retry duplicates them.
  it("says how many were awarded when a later one fails, and shows those", async () => {
    mocks.resolveAwardSubject.mockImplementation(async (raw: string) =>
      raw === "bob" ? { did: OTHER } : { did: SUBJECT },
    );
    mocks.awardBadge
      .mockResolvedValueOnce({ uri: AWARD_URI, cid: "bafyawd" })
      .mockRejectedValueOnce(
        new WriteRejectedError("awardBadge", [], { status: 403, code: "Forbidden" }),
      );

    expect(await award(["alice", "bob"])).toMatchObject({
      ok: false,
      reason: "unknown",
      message: expect.stringMatching(/^Awarded 1 before an error/),
    });
    const expired = mocks.updateTag.mock.calls.flat();
    expect(expired).toEqual(expect.arrayContaining([`badges:${SUBJECT}`, `badge:${DEF_URI}`]));
    expect(expired).not.toContain(`badges:${OTHER}`);
  });
});

describe("rate limits", () => {
  it.each([
    ["respondToBadge", () => respondToBadge(USER, { awardUri: AWARD_URI, response: "accepted" })],
    ["createBadge", () => createBadge(USER, badge())],
    ["awardBadgeToSubjects", () => award([SUBJECT])],
  ])("lets %s run 30 times a minute, then refuses without writing", async (_, act) => {
    mocks.countInWindow.mockResolvedValue(30);
    expect(await act()).toMatchObject({ ok: true });
    expect(mocks.countInWindow).toHaveBeenNthCalledWith(1, `write:badge:${USER}`, 60, 1);

    for (const write of WRITES) write.mockClear();
    mocks.countInWindow.mockResolvedValue(31);
    expect(await act()).toEqual(tooFast());
    for (const write of WRITES) expect(write).not.toHaveBeenCalled();
  });

  // A batch writes a record per recipient, which one call must not hide.
  it("counts each recipient against 400 awards a minute, before writing any", async () => {
    mocks.resolveAwardSubject.mockImplementation(async (did: string) => ({ did }));
    mocks.countInWindow.mockResolvedValueOnce(1).mockResolvedValueOnce(400);
    expect(await award([SUBJECT, OTHER, SUBJECT])).toMatchObject({ ok: true, count: 2 });
    expect(mocks.countInWindow).toHaveBeenLastCalledWith(`write:badge-award:${USER}`, 60, 2);

    mocks.awardBadge.mockClear();
    mocks.countInWindow.mockResolvedValueOnce(2).mockResolvedValueOnce(401);
    expect(await award([SUBJECT, OTHER])).toEqual(tooFast());
    expect(mocks.awardBadge).not.toHaveBeenCalled();
  });
});
