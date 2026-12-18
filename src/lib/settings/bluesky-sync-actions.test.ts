import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReadRepository } from "@/lib/hypercerts/repo-reads";

const mocks = vi.hoisted(() => ({
  authorizeWrite: vi.fn(),
  countInWindow: vi.fn(),
  readRepositoryFor: vi.fn(),
  actorCards: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackServerEvent: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({
  getOAuthSession: vi.fn(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/lib/auth/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/lib/hypercerts/queries/actors", () => ({
  actorCards: mocks.actorCards,
}));
vi.mock("@/lib/hypercerts/repo-reads", () => ({
  readRepositoryFor: mocks.readRepositoryFor,
}));
vi.mock("@/lib/hypercerts/sdk", () => ({
  sdkContext: vi.fn(),
  writeFailure: vi.fn(),
  writeTo: vi.fn(),
}));
vi.mock("@/lib/hypercerts/write-access", () => ({
  authorizeWrite: mocks.authorizeWrite,
}));

import { compareSocialGraph } from "./bluesky-sync-actions";

const CALLER = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const SUBJECT_CERT = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const SUBJECT_BSKY = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";

describe("compareSocialGraph", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizeWrite.mockResolvedValue({ ok: true, session: { did: CALLER } });
    mocks.countInWindow.mockResolvedValue(1);
    mocks.actorCards.mockResolvedValue(new Map());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("returns partial subjects with truncated=true when the 30s deadline aborts a later page", async () => {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("timed out", "TimeoutError")), ms);
      return controller.signal;
    });

    const repo: ReadRepository = {
      did: CALLER,
      getRecord: async () => null,
      listRecords: async (collection, options) => {
        if (collection === "app.certified.graph.follow") {
          return {
            records: [
              {
                uri: `at://${CALLER}/app.certified.graph.follow/1`,
                cid: "bafy1",
                value: { subject: { did: SUBJECT_CERT } },
              },
            ],
          };
        }
        if (!options?.cursor) {
          return {
            records: [
              {
                uri: `at://${CALLER}/app.bsky.graph.follow/1`,
                cid: "bafy2",
                value: { subject: SUBJECT_BSKY },
              },
            ],
            cursor: "page-2",
          };
        }
        return await new Promise((_, reject) => {
          options.signal?.addEventListener(
            "abort",
            () => reject(options.signal?.reason ?? new Error("aborted")),
            { once: true },
          );
        });
      },
    };
    mocks.readRepositoryFor.mockResolvedValue(repo);

    const pending = compareSocialGraph(CALLER);
    await vi.advanceTimersByTimeAsync(30_000);
    const result = await pending;

    expect(result).toMatchObject({
      ok: true,
      certifiedCount: 1,
      blueskyCount: 1,
      certifiedTruncated: false,
      blueskyTruncated: true,
    });
    if (result.ok) {
      expect(result.onlyBluesky.map((card) => card.did)).toEqual([SUBJECT_BSKY]);
      expect(result.onlyCertified.map((card) => card.did)).toEqual([SUBJECT_CERT]);
    }
  });

  it("rate-limits per caller and target repository after 30 scans in 5 minutes", async () => {
    mocks.countInWindow.mockResolvedValue(31);

    const result = await compareSocialGraph(CALLER);

    expect(mocks.countInWindow).toHaveBeenCalledWith(`bsky-sync:${CALLER}:${CALLER}`, 300);
    expect(result).toEqual({
      ok: false,
      message: "Too many sync checks. Wait a few minutes and try again.",
    });
    expect(mocks.readRepositoryFor).not.toHaveBeenCalled();
  });
});
