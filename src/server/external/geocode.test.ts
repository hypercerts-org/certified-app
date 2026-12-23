import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  countInWindow: vi.fn(),
  logError: vi.fn(),
}));

class MockStoreUnavailableError extends Error {}

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));
vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: MockStoreUnavailableError,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { getPlaceLabel, placeLabel, searchPlaces } = await import("./geocode");

// Nominatim's address fields, as it returns them at city level (zoom 10).
describe("placeLabel", () => {
  it("names the city and the country", () => {
    expect(
      placeLabel({
        city: "Corvallis",
        county: "Benton County",
        state: "Oregon",
        country: "United States",
      }),
    ).toBe("Corvallis, United States");
    expect(placeLabel({ city: "Nairobi", state: "Nairobi County", country: "Kenya" })).toBe(
      "Nairobi, Kenya",
    );
  });

  it("takes a town or village where there is no city", () => {
    expect(placeLabel({ town: "Gnesta", county: "Södermanland", country: "Sweden" })).toBe(
      "Gnesta, Sweden",
    );
    expect(placeLabel({ village: "Timbi-Madina", country: "Guinea" })).toBe("Timbi-Madina, Guinea");
  });

  it("falls back to the county or region in the countryside", () => {
    expect(
      placeLabel({ county: "Dalaba Prefecture", state: "Mamou Region", country: "Guinea" }),
    ).toBe("Dalaba Prefecture, Guinea");
  });

  it("is the country alone, or nothing without one", () => {
    expect(placeLabel({ country: "Kenya" })).toBe("Kenya");
    expect(placeLabel({ city: "Somewhere" })).toBeNull();
  });
});

describe("geocode rate limiting and bounded queue", () => {
  const originalFetch = globalThis.fetch;
  let testClock = Date.parse("2026-12-17T12:00:00Z");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    testClock += 60_000;
    vi.setSystemTime(testClock);
    mocks.countInWindow.mockResolvedValue(1);
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it("isolates render-triggered lookups from the signed-in location picker budget", async () => {
    mocks.countInWindow.mockImplementation(async (key: string) =>
      key === "geocode:render" ? 31 : 1,
    );
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify([{ display_name: "Nairobi", lat: "-1.29", lon: "36.82" }]), {
          status: 200,
        }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // Render-triggered lookups (both getPlaceLabel and default searchPlaces
    // used by placeOf) charge `geocode:render` and never touch `geocode:picker`.
    await expect(getPlaceLabel({ lat: -1.29, lng: 36.82 })).resolves.toBeNull();
    const renderSearch = searchPlaces("Nairobi");
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(renderSearch).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.countInWindow).not.toHaveBeenCalledWith("geocode:picker", 60);

    // Signed-in picker search still succeeds using its reserved 20/min bucket.
    const pickerPromise = searchPlaces("Nairobi", { bucket: "picker" });
    await vi.advanceTimersByTimeAsync(1_500);
    await expect(pickerPromise).resolves.toHaveLength(1);
    expect(mocks.countInWindow).toHaveBeenCalledWith("geocode:picker", 60);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects picker lookups when the picker bucket is exceeded", async () => {
    mocks.countInWindow.mockResolvedValueOnce(21);
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(searchPlaces("Nairobi", { bucket: "picker" })).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("bounds queued waiters and spaces Nominatim requests 1 second apart", async () => {
    const callTimes: number[] = [];
    globalThis.fetch = vi.fn(async () => {
      callTimes.push(Date.now());
      return new Response(JSON.stringify([{ display_name: "Place", lat: "1", lon: "2" }]), {
        status: 200,
      });
    }) as unknown as typeof fetch;

    // Fire 10 concurrent searches: 1 runs immediately, 5 fit inside the 5s wait
    // budget, and the remaining 4 fail fast without queuing or calling fetch.
    const pending = Array.from({ length: 10 }, (_, i) => searchPlaces(`city ${i}`));
    await vi.advanceTimersByTimeAsync(6_000);
    const results = await Promise.all(pending);

    const succeeded = results.filter((r) => r.length === 1);
    const failedFast = results.filter((r) => r.length === 0);
    expect(succeeded).toHaveLength(6);
    expect(failedFast).toHaveLength(4);
    expect(mocks.countInWindow).toHaveBeenCalledTimes(6);
    for (let i = 1; i < callTimes.length; i++) {
      expect(callTimes[i] - callTimes[i - 1]).toBeGreaterThanOrEqual(1_000);
    }
  });

  it("fails open to the local bounded queue when Valkey is unavailable or misconfigured", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new MockStoreUnavailableError("down"));
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify([{ display_name: "Nairobi", lat: "-1.29", lon: "36.82" }]), {
          status: 200,
        }),
    ) as unknown as typeof fetch;

    const first = searchPlaces("Nairobi");
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await first).toHaveLength(1);
    expect(mocks.logError).not.toHaveBeenCalled();

    mocks.countInWindow.mockRejectedValueOnce(
      new Error("OAuth needs an https PUBLIC_URL in production."),
    );
    const second = searchPlaces("Mombasa");
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await second).toHaveLength(1);
    expect(mocks.logError).toHaveBeenCalledWith(
      "[geocode] global rate limit check failed",
      expect.any(Error),
    );
  });
});
