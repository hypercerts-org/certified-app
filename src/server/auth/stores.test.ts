import type { NodeSavedSession, NodeSavedState } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  store: vi.fn(),
}));

vi.mock("@/server/valkey", () => ({
  store: (
    fn: (r: { get: typeof mocks.get; set: typeof mocks.set; del: typeof mocks.del }) => unknown,
  ) => mocks.store(fn),
  storeKey: (key: string) => `test:${key}`,
}));

const { jsonStore, stateStore, sessionStore } = await import("./stores");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.set.mockResolvedValue("OK");
  mocks.get.mockResolvedValue(null);
  mocks.del.mockResolvedValue(1);
  mocks.store.mockImplementation(
    async (
      fn: (r: { get: typeof mocks.get; set: typeof mocks.set; del: typeof mocks.del }) => unknown,
    ) => fn({ get: mocks.get, set: mocks.set, del: mocks.del }),
  );
});

describe("jsonStore", () => {
  it("stores payloads within maxBytes with their prefix and TTL", async () => {
    const s = jsonStore<{ ok: boolean; note: string }>("custom:", 120, 64);
    await s.set("k1", { ok: true, note: "hello" });

    expect(mocks.store).toHaveBeenCalledTimes(1);
    expect(mocks.set).toHaveBeenCalledWith("test:custom:k1", '{"ok":true,"note":"hello"}', {
      expiration: { type: "EX", value: 120 },
    });
  });

  it("allows payloads whose UTF-8 byte length equals maxBytes", async () => {
    const value = { v: "a".repeat(10) };
    const exactBytes = Buffer.byteLength(JSON.stringify(value), "utf8");
    const s = jsonStore<typeof value>("exact:", 60, exactBytes);

    await s.set("k1", value);

    expect(mocks.store).toHaveBeenCalledTimes(1);
    expect(mocks.set).toHaveBeenCalledWith("test:exact:k1", JSON.stringify(value), {
      expiration: { type: "EX", value: 60 },
    });
  });

  it("rejects payloads exceeding maxBytes (counting UTF-8 bytes) without calling store", async () => {
    // 4-byte UTF-8 characters exceed a 32-byte cap even when JS string length is small.
    const s = jsonStore<{ text: string }>("capped:", 60, 32);

    await expect(s.set("k1", { text: "🌍".repeat(8) })).rejects.toThrow(/exceeds 32 bytes/);
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("writes normally when maxBytes is omitted", async () => {
    const s = jsonStore<{ blob: string }>("uncapped:", 60);
    const large = { blob: "x".repeat(40_000) };

    await s.set("k1", large);

    expect(mocks.store).toHaveBeenCalledTimes(1);
    expect(mocks.set).toHaveBeenCalledWith("test:uncapped:k1", JSON.stringify(large), {
      expiration: { type: "EX", value: 60 },
    });
  });
});

describe("OAuth Valkey store caps", () => {
  it("caps stateStore payloads at 16 KB so oversized authorization state cannot bloat Valkey", async () => {
    const okState = { iss: "https://pds.example", verifier: "abc" } as unknown as NodeSavedState;
    await stateStore.set("state-ok", okState);
    expect(mocks.store).toHaveBeenCalledTimes(1);

    mocks.store.mockClear();
    mocks.set.mockClear();

    const oversizedState = {
      iss: "https://pds.example",
      verifier: "x".repeat(16 * 1024),
    } as unknown as NodeSavedState;
    await expect(stateStore.set("state-big", oversizedState)).rejects.toThrow(/16384 bytes/);
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("caps sessionStore payloads at 32 KB so oversized PDS token responses cannot bloat Valkey", async () => {
    const okSession = {
      tokenSet: { sub: "did:plc:user11111111111111111111", access_token: "tok" },
    } as unknown as NodeSavedSession;
    await sessionStore.set("did:plc:user11111111111111111111", okSession);
    expect(mocks.store).toHaveBeenCalledTimes(1);

    mocks.store.mockClear();
    mocks.set.mockClear();

    const oversizedSession = {
      tokenSet: { sub: "did:plc:user11111111111111111111", access_token: "x".repeat(32 * 1024) },
    } as unknown as NodeSavedSession;
    await expect(
      sessionStore.set("did:plc:user11111111111111111111", oversizedSession),
    ).rejects.toThrow(/32768 bytes/);
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });
});
