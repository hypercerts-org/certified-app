import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("redis", () => ({
  createClient: () => ({
    on() {
      return this;
    },
    connect: mocks.connect,
  }),
}));
vi.mock("@/server/auth/config", () => ({ oauthMode: () => ({ kind: "loopback" }) }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

/** A Valkey that keeps counters. */
function valkey() {
  const counts = new Map<string, number>();
  return {
    multi: () => {
      let count = 0;
      const tx = {
        incrBy: (key: string, by: number) => {
          count = (counts.get(key) ?? 0) + by;
          counts.set(key, count);
          return tx;
        },
        expire: () => tx,
        exec: async () => [count, 1],
      };
      return tx;
    },
  };
}

describe("withinRateLimit", () => {
  let withinRateLimit: typeof import("./rate-limit").withinRateLimit;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: new Date("2026-12-28T12:00:00Z") });
    vi.stubEnv("VALKEY_URL", "redis://valkey.test");
    mocks.connect.mockResolvedValue(valkey());
    // Each test connects anew: the connection is kept in the module.
    vi.resetModules();
    ({ withinRateLimit } = await import("./rate-limit"));
    return () => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    };
  });

  it("allows up to the limit, refuses the next, and starts over the next minute", async () => {
    expect(await withinRateLimit("write:x:alice", 2)).toBe(true);
    expect(await withinRateLimit("write:x:alice", 2)).toBe(true);
    expect(await withinRateLimit("write:x:alice", 2)).toBe(false);
    // One account's writes don't use up another's.
    expect(await withinRateLimit("write:x:bob", 2)).toBe(true);

    vi.advanceTimersByTime(60_000);
    expect(await withinRateLimit("write:x:alice", 2)).toBe(true);
  });

  // Counting calls would let one action that writes 200 records through 200 times over.
  it("counts every record of a batch", async () => {
    expect(await withinRateLimit("write:x:alice", 400, { count: 200 })).toBe(true);
    expect(await withinRateLimit("write:x:alice", 400, { count: 200 })).toBe(true);
    expect(await withinRateLimit("write:x:alice", 400)).toBe(false);
  });

  // The limit protects against abuse; losing Valkey must not stop everyone from writing.
  it("allows writes while Valkey is down", async () => {
    mocks.connect.mockRejectedValue(new Error("ECONNREFUSED"));
    expect(await withinRateLimit("write:x:alice", 0)).toBe(true);
  });
});
