import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDid: vi.fn(),
  apiCall: vi.fn(),
  readOrNull: vi.fn(),
  withHandles: vi.fn(async <T>(cards: T[]) => cards),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/lib/identity", () => ({ getDid: mocks.getDid }));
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
  it("uses bidirectional getDid verification for handles and never trusts one-way getProfile", async () => {
    mocks.getDid.mockResolvedValueOnce(null);
    expect(await didOfSegment("borrowed.example.org")).toBeNull();
    expect(mocks.getDid).toHaveBeenCalledWith("borrowed.example.org");
    expect(mocks.readOrNull).not.toHaveBeenCalled();

    mocks.getDid.mockResolvedValueOnce("did:plc:verified1111111111111111");
    expect(await didOfSegment("Alice.Example.Org")).toBe("did:plc:verified1111111111111111");
    expect(mocks.getDid).toHaveBeenCalledWith("alice.example.org");
  });

  it("returns valid DIDs directly without resolving", async () => {
    expect(await didOfSegment("did:plc:direct111111111111111111")).toBe(
      "did:plc:direct111111111111111111",
    );
    expect(mocks.getDid).not.toHaveBeenCalled();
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
