import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError, WriteRejectedError } from "@hypercerts-org/sdk";
import { useFixedClock } from "@test/clock";
import { buildMalformed } from "@test/malformed";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReadRepository } from "@/server/hypercerts/write/repo-reads";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn(),
  countInWindow: vi.fn(),
  getReadRepository: vi.fn(),
  getActorCardsByDid: vi.fn(),
  getIndexedFollow: vi.fn(),
  followAccount: vi.fn(),
  getSdkContext: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", () => ({
  isMember: (...args: unknown[]) => mocks.isMember(...args),
  canEdit: vi.fn(async () => false),
}));
vi.mock("@/server/valkey", () => ({
  countInWindow: (...args: unknown[]) => mocks.countInWindow(...args),
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/hypercerts/queries/actors", () => ({
  getActorCardsByDid: (...args: unknown[]) => mocks.getActorCardsByDid(...args),
}));
vi.mock("@/server/hypercerts/queries/social", () => ({
  getIndexedFollow: (...args: unknown[]) => mocks.getIndexedFollow(...args),
}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({
  getReadRepository: (...args: unknown[]) => mocks.getReadRepository(...args),
}));
vi.mock("@hypercerts-org/sdk/social", () => ({
  followAccount: (...args: unknown[]) => mocks.followAccount(...args),
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  getSdkContext: (...args: unknown[]) => mocks.getSdkContext(...args),
}));
vi.mock("@/server/telemetry/analytics", () => ({ trackServerEvent: vi.fn(async () => {}) }));
vi.mock("@/server/telemetry/log", () => ({ logError: () => {} }));

import {
  compareSocialGraph,
  exportCertifiedFollowsToBluesky,
  importBlueskyFollows,
  revalidateBlueskySync,
} from "./bluesky-sync";

const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz" as const;
const GROUP = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa" as const;
const BOB = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb" as const;
const CAROL = "did:plc:cccccccccccccccccccccccc" as const;
const DAVE = "did:plc:dddddddddddddddddddddddd" as const;
const SESSION = { did: ALICE } as unknown as OAuthSession;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.countInWindow.mockResolvedValue(1);
  mocks.getActorCardsByDid.mockResolvedValue(new Map());
  mocks.getSdkContext.mockResolvedValue({});
  mocks.getIndexedFollow.mockResolvedValue({ uri: "at://follow/1", cid: "bafy1" });
});

describe("sync input", () => {
  const notAList = buildMalformed("did:plc:x");

  it.each<[string, () => Promise<unknown>]>([
    ["compareSocialGraph", () => compareSocialGraph(buildMalformed("alice.example"))],
    [
      "importBlueskyFollows, account",
      () => importBlueskyFollows(buildMalformed("alice.example"), [BOB]),
    ],
    ["importBlueskyFollows, subjects", () => importBlueskyFollows(GROUP, notAList)],
    [
      "revalidateBlueskySync, account",
      () => revalidateBlueskySync(buildMalformed("alice.example"), [BOB]),
    ],
    ["revalidateBlueskySync, subjects", () => revalidateBlueskySync(GROUP, notAList)],
    ["exportCertifiedFollowsToBluesky", () => exportCertifiedFollowsToBluesky(notAList)],
  ])("%s: refuses malformed input before reading the session", async (_name, act) => {
    // revalidateBlueskySync answers nothing either way.
    expect([undefined, false]).toContain(((await act()) as { ok: boolean } | undefined)?.ok);
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });
});

describe("compareSocialGraph", () => {
  it("refuses non-members before touching the PDS", async () => {
    mocks.isMember.mockResolvedValueOnce(false);

    expect(await compareSocialGraph(GROUP)).toMatchObject({ ok: false });
    expect(mocks.getReadRepository).not.toHaveBeenCalled();
  });

  it("computes the diff between Certified and Bluesky follows accurately", async () => {
    mocks.getReadRepository.mockResolvedValueOnce({
      did: GROUP,
      getRecord: async () => null,
      listRecords: async (collection: string) => ({
        records:
          collection === "app.certified.graph.follow"
            ? [{ uri: "at://c/1", cid: "bafy1", value: { subject: { did: BOB } } }]
            : [
                { uri: "at://b/1", cid: "bafy2", value: { subject: BOB } },
                { uri: "at://b/2", cid: "bafy3", value: { subject: CAROL } },
              ],
      }),
    });

    const res = await compareSocialGraph(GROUP);

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.certifiedCount).toBe(1);
      expect(res.blueskyCount).toBe(2);
      expect(res.inBothCount).toBe(1);
      expect(res.onlyBluesky.map((a) => a.did)).toEqual([CAROL]);
      expect(res.onlyCertified).toEqual([]);
    }
  });

  it("stops scanning immediately on empty pages even when the PDS returns changing cursors", async () => {
    let calls = 0;
    mocks.getReadRepository.mockResolvedValueOnce({
      did: ALICE,
      getRecord: async () => null,
      listRecords: async () => ({ records: [], cursor: `cur-${++calls}` }),
    });

    const res = await compareSocialGraph(ALICE);

    expect(res).toMatchObject({
      ok: true,
      certifiedCount: 0,
      blueskyCount: 0,
      certifiedTruncated: false,
      blueskyTruncated: false,
    });
    expect(calls).toBe(2);
  });

  it("caps follow scanning at 200 total pages (100 per collection) and passes an AbortSignal", async () => {
    let calls = 0;
    const seenSignals: (AbortSignal | undefined)[] = [];
    mocks.getReadRepository.mockResolvedValueOnce({
      did: ALICE,
      getRecord: async () => null,
      listRecords: async (_collection: string, opts?: { signal?: AbortSignal }) => {
        seenSignals.push(opts?.signal);
        return {
          records: [{ uri: "at://f/1", cid: "bafy1", value: { subject: BOB } }],
          cursor: `next-${++calls}`,
        };
      },
    });

    const res = await compareSocialGraph(ALICE);

    expect(res).toMatchObject({
      ok: true,
      certifiedTruncated: true,
      blueskyTruncated: true,
    });
    expect(calls).toBe(200);
    expect(seenSignals[0]).toBeInstanceOf(AbortSignal);
  });

  it("returns a partial diff with blueskyTruncated=true when the 30s timeout aborts a later page", async () => {
    const clock = useFixedClock();
    const controller = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);

    let markPage2Started!: () => void;
    const page2Started = new Promise<void>((resolve) => {
      markPage2Started = resolve;
    });

    const repo: ReadRepository = {
      did: ALICE,
      getRecord: async () => null,
      listRecords: async (collection, options) => {
        if (collection === "app.certified.graph.follow") {
          return {
            records: [
              {
                uri: `at://${ALICE}/app.certified.graph.follow/1`,
                cid: "bafy1",
                value: { subject: { did: BOB } },
              },
            ],
          };
        }
        if (!options?.cursor) {
          return {
            records: [
              {
                uri: `at://${ALICE}/app.bsky.graph.follow/1`,
                cid: "bafy2",
                value: { subject: CAROL },
              },
            ],
            cursor: "page-2",
          };
        }
        markPage2Started();
        return await new Promise((_, reject) => {
          options.signal?.addEventListener(
            "abort",
            () => reject(options.signal?.reason ?? new Error("aborted")),
            { once: true },
          );
        });
      },
    };
    mocks.getReadRepository.mockResolvedValueOnce(repo);

    const pending = compareSocialGraph(ALICE);
    await page2Started;
    expect(timeoutSpy).toHaveBeenCalledWith(30_000);
    await clock.advance(30_000);
    controller.abort(new DOMException("timed out", "TimeoutError"));
    const result = await pending;

    expect(result).toMatchObject({
      ok: true,
      certifiedCount: 1,
      blueskyCount: 1,
      certifiedTruncated: false,
      blueskyTruncated: true,
    });
    if (result.ok) {
      expect(result.onlyBluesky.map((card) => card.did)).toEqual([CAROL]);
      expect(result.onlyCertified.map((card) => card.did)).toEqual([BOB]);
    }
  });

  it("allows 30 scans in 5 minutes per caller and repository, and reads nothing past that", async () => {
    mocks.getReadRepository.mockResolvedValueOnce({
      did: GROUP,
      getRecord: async () => null,
      listRecords: async () => ({ records: [] }),
    });
    mocks.countInWindow.mockResolvedValueOnce(30);
    expect(await compareSocialGraph(GROUP)).toMatchObject({ ok: true });
    mocks.getReadRepository.mockClear();
    mocks.countInWindow.mockResolvedValueOnce(31);

    const res = await compareSocialGraph(GROUP);

    expect(res).toEqual({
      ok: false,
      message: "Too many sync checks. Wait a few minutes and try again.",
    });
    expect(mocks.countInWindow.mock.calls).toEqual(
      Array(2).fill([`bsky-sync:${ALICE}:${GROUP}`, 300, 1]),
    );
    expect(mocks.getReadRepository).not.toHaveBeenCalled();
  });
});

describe("importBlueskyFollows and revalidateBlueskySync", () => {
  it("refuses non-members before writing follows", async () => {
    mocks.isMember.mockResolvedValueOnce(false);

    expect(await importBlueskyFollows(GROUP, [BOB])).toMatchObject({ ok: false });
    expect(mocks.followAccount).not.toHaveBeenCalled();
  });

  it("expires nothing for non-members", async () => {
    mocks.isMember.mockResolvedValueOnce(false);

    await revalidateBlueskySync(GROUP, [BOB]);
    expect(mocks.updateTag).not.toHaveBeenCalled();
  });

  it("skips self and duplicates, and maps unknown vs rejected outcomes via real getWriteFailure", async () => {
    mocks.followAccount
      .mockResolvedValueOnce({ uri: "at://follow/1" })
      .mockRejectedValueOnce(new WriteOutcomeUnknownError("followAccount: timeout", []))
      .mockRejectedValueOnce(
        new WriteRejectedError("invalid subject", [], { status: 400, code: "InvalidRequest" }),
      );

    const res = await importBlueskyFollows(GROUP, [GROUP, BOB, BOB, CAROL, DAVE]);

    expect(res).toEqual({
      ok: true,
      imported: 1,
      failed: 1,
      unknown: 1,
      errors: [
        {
          subjectDid: CAROL,
          message: "Couldn't confirm whether this follow was imported. Reload to check.",
          unknown: true,
        },
        {
          subjectDid: DAVE,
          message: "Couldn't import this follow.",
          unknown: false,
        },
      ],
    });
    expect(mocks.followAccount).toHaveBeenCalledTimes(3);
    expect(mocks.followAccount).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      { subject: { did: BOB } },
      { repo: GROUP },
    );
  });

  it("waits for the last imported follow in the index before expiring any page", async () => {
    mocks.getIndexedFollow.mockResolvedValueOnce(null);
    const expiredWhenChecked: number[] = [];
    mocks.getIndexedFollow.mockImplementation(async () => {
      expiredWhenChecked.push(mocks.updateTag.mock.calls.length);
      return { uri: "at://follow/2", cid: "bafy2" };
    });

    await revalidateBlueskySync(GROUP, [BOB, BOB, CAROL]);

    expect(mocks.getIndexedFollow).toHaveBeenCalledTimes(2);
    expect(mocks.getIndexedFollow).toHaveBeenLastCalledWith(GROUP, CAROL);
    expect(expiredWhenChecked).toEqual([0]);
    expect(mocks.updateTag.mock.calls.flat()).toEqual(
      [GROUP, BOB, CAROL].flatMap((did) => [`follows:${did}`, `feed:${did}`]),
    );
  });
});

describe("exportCertifiedFollowsToBluesky", () => {
  it("refuses signed-out callers", async () => {
    mocks.getOAuthSession.mockResolvedValueOnce(null);

    expect(await exportCertifiedFollowsToBluesky([BOB])).toMatchObject({ ok: false });
  });

  it("skips self and distinguishes 200 success, 502 unknown, and 400 failure", async () => {
    let calls = 0;
    mocks.getOAuthSession.mockResolvedValueOnce({
      did: ALICE,
      fetchHandler: async () => {
        calls++;
        if (calls === 1) {
          return Response.json({
            uri: `at://${ALICE}/app.bsky.graph.follow/3k2a`,
            cid: "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku",
          });
        }
        if (calls === 2) {
          return Response.json({ error: "UpstreamFailure" }, { status: 502 });
        }
        return Response.json({ error: "InvalidRequest", message: "bad" }, { status: 400 });
      },
    } as unknown as OAuthSession);

    const res = await exportCertifiedFollowsToBluesky([ALICE, BOB, CAROL, DAVE]);

    expect(res).toEqual({
      ok: true,
      imported: 1,
      failed: 1,
      unknown: 1,
      errors: [
        {
          subjectDid: CAROL,
          message: "Couldn't confirm whether this follow was added on Bluesky. Reload to check.",
          unknown: true,
        },
        {
          subjectDid: DAVE,
          message: "Couldn't add this follow on Bluesky.",
          unknown: false,
        },
      ],
    });
  });
});
