import { type FixedClock, useFixedClock } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class MockStoreUnavailableError extends Error {}
  return {
    countInWindow: vi.fn(),
    logError: vi.fn(),
    MockStoreUnavailableError,
  };
});

vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));
vi.mock("@/server/valkey", () => ({
  countInWindow: mocks.countInWindow,
  StoreUnavailableError: mocks.MockStoreUnavailableError,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

import { formatPlaceLabel } from "./geocode";

// Nominatim's address fields, as it returns them at city level (zoom 10).
describe("formatPlaceLabel", () => {
  it("names the city and the country", () => {
    expect(
      formatPlaceLabel({
        city: "Corvallis",
        county: "Benton County",
        state: "Oregon",
        country: "United States",
      }),
    ).toBe("Corvallis, United States");
    expect(formatPlaceLabel({ city: "Nairobi", state: "Nairobi County", country: "Kenya" })).toBe(
      "Nairobi, Kenya",
    );
  });

  it("takes a town or village where there is no city", () => {
    expect(formatPlaceLabel({ town: "Gnesta", county: "Södermanland", country: "Sweden" })).toBe(
      "Gnesta, Sweden",
    );
    expect(formatPlaceLabel({ village: "Timbi-Madina", country: "Guinea" })).toBe(
      "Timbi-Madina, Guinea",
    );
  });

  it("falls back to the county or region in the countryside", () => {
    expect(
      formatPlaceLabel({ county: "Dalaba Prefecture", state: "Mamou Region", country: "Guinea" }),
    ).toBe("Dalaba Prefecture, Guinea");
  });

  it("is the country alone, or nothing without one", () => {
    expect(formatPlaceLabel({ country: "Kenya" })).toBe("Kenya");
    expect(formatPlaceLabel({ city: "Somewhere" })).toBeNull();
  });
});

describe("geocode rate limiting and bounded queue", () => {
  let clock: FixedClock;
  let getPlaceLabel: typeof import("./geocode").getPlaceLabel;
  let searchPlaces: typeof import("./geocode").searchPlaces;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    clock = useFixedClock();
    mocks.countInWindow.mockResolvedValue(1);
    ({ getPlaceLabel, searchPlaces } = await import("./geocode"));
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
    vi.stubGlobal("fetch", fetchMock);

    // Render-triggered lookups (both getPlaceLabel and default searchPlaces
    // used by getPlaceFromRecord) charge `geocode:render` and never touch `geocode:picker`.
    await expect(getPlaceLabel({ lat: -1.29, lng: 36.82 })).resolves.toBeNull();
    const renderSearch = searchPlaces("Nairobi");
    await clock.advance(1_500);
    await expect(renderSearch).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.countInWindow).not.toHaveBeenCalledWith("geocode:picker", 60, 1);

    // Signed-in picker search still succeeds using its reserved 20/min bucket.
    const pickerPromise = searchPlaces("Nairobi", { bucket: "picker" });
    await clock.advance(1_500);
    await expect(pickerPromise).resolves.toHaveLength(1);
    expect(mocks.countInWindow).toHaveBeenCalledWith("geocode:picker", 60, 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects picker lookups when the picker bucket is exceeded", async () => {
    mocks.countInWindow.mockResolvedValueOnce(21);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(searchPlaces("Nairobi", { bucket: "picker" })).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("bounds queued waiters and spaces Nominatim requests 1 second apart", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify([{ display_name: "Place", lat: "1", lon: "2" }]), {
          status: 200,
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    // Fire 10 concurrent searches: 1 runs immediately, 5 fit inside the 5s wait
    // budget, and the remaining 4 fail fast without queuing or calling fetch.
    const pending = Array.from({ length: 10 }, (_, i) => searchPlaces(`city ${i}`));
    await clock.advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    for (let dispatched = 1; dispatched < 6; dispatched++) {
      await clock.advance(999);
      expect(fetchMock).toHaveBeenCalledTimes(dispatched);
      await clock.advance(1);
      expect(fetchMock).toHaveBeenCalledTimes(dispatched + 1);
    }

    await clock.advance(1_000);
    const results = await Promise.all(pending);

    expect(results.filter((r) => r.length === 1)).toHaveLength(6);
    expect(results.filter((r) => r.length === 0)).toHaveLength(4);
    expect(mocks.countInWindow).toHaveBeenCalledTimes(6);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("fails open to the local bounded queue when Valkey is unavailable or misconfigured", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new mocks.MockStoreUnavailableError("down"));
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify([{ display_name: "Nairobi", lat: "-1.29", lon: "36.82" }]), {
            status: 200,
          }),
      ),
    );

    const first = searchPlaces("Nairobi");
    await clock.advance(1_500);
    expect(await first).toHaveLength(1);
    expect(mocks.logError).not.toHaveBeenCalled();

    mocks.countInWindow.mockRejectedValueOnce(
      new Error("OAuth needs an https PUBLIC_URL in production."),
    );
    const second = searchPlaces("Mombasa");
    await clock.advance(1_500);
    expect(await second).toHaveLength(1);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith("[rate-limit] check failed", expect.any(Error));
  });
});
