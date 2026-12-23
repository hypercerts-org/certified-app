import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const logError = vi.fn();
vi.mock("@/server/telemetry/log", () => ({ logError: (...args: unknown[]) => logError(...args) }));

const { getBlueskyHandles, getBlueskyProfile, getBlueskyProfiles, searchBlueskyActors } =
  await import("./bluesky");

const DID = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const originalFetch = globalThis.fetch;

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("bluesky", () => {
  it("keeps only valid handles and https avatars, and drops views without a DID", async () => {
    globalThis.fetch = vi.fn(async () =>
      Response.json({
        actors: [
          { did: DID, handle: "x/../settings?", displayName: "  ", avatar: "http://a.example/x" },
          { did: "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb", handle: "handle.invalid" },
          { handle: "nodid.bsky.social" },
        ],
      }),
    ) as unknown as typeof fetch;

    expect(await searchBlueskyActors("x", 5, true)).toEqual([
      { did: DID, handle: null, displayName: null, avatarUrl: null },
      { did: "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb", handle: null, displayName: null, avatarUrl: null },
    ]);
    const url = String(vi.mocked(globalThis.fetch).mock.calls[0][0]);
    expect(url).toContain("/xrpc/app.bsky.actor.searchActorsTypeahead?q=x&limit=5");
  });

  it("asks for profiles in batches of 25", async () => {
    const dids = Array.from({ length: 30 }, (_, i) => `did:plc:${String(i).padStart(24, "a")}`);
    globalThis.fetch = vi.fn(async (url: string) =>
      Response.json({
        profiles: new URL(url).searchParams.getAll("actors").map((did) => ({ did })),
      }),
    ) as unknown as typeof fetch;

    const profiles = await getBlueskyProfiles(dids);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(profiles.map((p) => p.did)).toEqual(dids);
  });

  it("answers nothing, and logs, when Bluesky fails", async () => {
    globalThis.fetch = vi.fn(
      async () => new Response(null, { status: 503 }),
    ) as unknown as typeof fetch;
    expect(await getBlueskyProfile(DID)).toBeNull();
    expect(logError).toHaveBeenCalledWith(
      "[bluesky] app.bsky.actor.getProfile failed",
      expect.any(Error),
    );

    globalThis.fetch = vi.fn(async () => {
      throw new Error("timeout");
    }) as unknown as typeof fetch;
    expect(await getBlueskyProfiles([DID])).toEqual([]);
  });

  it("gives the sitemap verified handles, and throws rather than answer nothing", async () => {
    const other = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
    globalThis.fetch = vi.fn(async () =>
      Response.json({
        profiles: [
          { did: DID, handle: "someone.example" },
          { did: other, handle: "handle.invalid" },
        ],
      }),
    ) as unknown as typeof fetch;
    expect(await getBlueskyHandles([DID, other, "did:plc:cccccccccccccccccccccccc"])).toEqual(
      new Map([
        [DID, "someone.example"],
        [other, null],
      ]),
    );

    globalThis.fetch = vi.fn(
      async () => new Response(null, { status: 503 }),
    ) as unknown as typeof fetch;
    await expect(getBlueskyHandles([DID])).rejects.toThrow("HTTP 503");
  });
});
