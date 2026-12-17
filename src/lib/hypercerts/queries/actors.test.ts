import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDid: vi.fn(),
  checkHandle: vi.fn(),
  apiCall: vi.fn(),
  readOrNull: vi.fn(),
  withHandles: vi.fn(async <T>(cards: T[]) => cards),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/lib/identity", () => ({
  getDid: mocks.getDid,
  checkHandle: mocks.checkHandle,
}));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));
vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>();
  return {
    ...actual,
    api: { call: mocks.apiCall },
    readOrNull: mocks.readOrNull,
    publicData: vi.fn(),
    read: () => ({}),
    withHandles: mocks.withHandles,
  };
});

const { actorCards, didOfSegment } = await import("./actors");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.withHandles.mockImplementation(async <T>(cards: T[]) => cards);
});

describe("didOfSegment (F31)", () => {
  it("rejects one-way borrowed handles even if getProfile returns a victim DID", async () => {
    mocks.readOrNull.mockResolvedValueOnce({
      profile: { did: "did:plc:victim111111111111111111" },
    });
    mocks.checkHandle.mockResolvedValueOnce("victim.bsky.social");
    expect(await didOfSegment("borrowed.example.org")).toBeNull();
    expect(mocks.checkHandle).toHaveBeenCalledWith("did:plc:victim111111111111111111");
  });

  it("accepts indexed handles verified bidirectionally via checkHandle", async () => {
    mocks.readOrNull.mockResolvedValueOnce({
      profile: { did: "did:plc:verified1111111111111111" },
    });
    mocks.checkHandle.mockResolvedValueOnce("alice.example.org");
    expect(await didOfSegment("Alice.Example.Org")).toBe("did:plc:verified1111111111111111");
  });

  it("propagates transient resolver failures instead of caching a 404 for an indexed handle", async () => {
    mocks.readOrNull.mockResolvedValueOnce({
      profile: { did: "did:plc:verified1111111111111111" },
    });
    mocks.checkHandle.mockRejectedValueOnce(new Error("Handle check timed out"));
    await expect(didOfSegment("alice.example.org")).rejects.toThrow("Handle check timed out");
  });

  it("falls back to bidirectional getDid for accounts with no Certified profile record yet", async () => {
    mocks.readOrNull.mockResolvedValueOnce(null);
    mocks.getDid.mockResolvedValueOnce("did:plc:unindexed111111111111111");
    expect(await didOfSegment("newcomer.bsky.social")).toBe("did:plc:unindexed111111111111111");
    expect(mocks.getDid).toHaveBeenCalledWith("newcomer.bsky.social");
  });

  it("returns valid DIDs directly without resolving", async () => {
    expect(await didOfSegment("did:plc:direct111111111111111111")).toBe(
      "did:plc:direct111111111111111111",
    );
    expect(mocks.getDid).not.toHaveBeenCalled();
    expect(mocks.checkHandle).not.toHaveBeenCalled();
  });
});

describe("actorCards (F4, F35, F45)", () => {
  it("drops malformed DIDs before calling getActors and soft-fails when a batch throws", async () => {
    mocks.apiCall.mockResolvedValueOnce({
      actors: [
        {
          did: "did:plc:valid1111111111111111111",
          profile: { record: { displayName: "Valid" } },
          organization: null,
        },
      ],
    });

    const cards = await actorCards(
      ["did:plc:valid1111111111111111111", "did:plc:bad:", "not-a-did", ""],
      false,
    );
    expect(mocks.apiCall).toHaveBeenCalledTimes(1);
    expect(mocks.apiCall.mock.calls[0]?.[1]).toEqual({
      actors: ["did:plc:valid1111111111111111111"],
    });
    expect(cards.get("did:plc:valid1111111111111111111")?.displayName).toBe("Valid");

    mocks.apiCall.mockRejectedValueOnce(new Error("upstream 500"));
    const failed = await actorCards(["did:plc:valid1111111111111111111"], false);
    expect(failed.size).toBe(0);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });
});
