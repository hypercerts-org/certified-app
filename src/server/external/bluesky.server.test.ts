import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Did } from "@/lib/records/identifiers";

const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
}));

vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

import {
  getBlueskyHandles,
  getBlueskyProfile,
  getBlueskyProfiles,
  searchBlueskyActors,
} from "./bluesky";

const DID = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa" as const;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("bluesky", () => {
  it("keeps only valid handles and https avatars, and drops views without a DID", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      Response.json({
        actors: [
          { did: DID, handle: "x/../settings?", displayName: "  ", avatar: "http://a.example/x" },
          { did: "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb", handle: "handle.invalid" },
          { handle: "nodid.bsky.social" },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await searchBlueskyActors("x", 5, true)).toEqual([
      { did: DID, handle: null, displayName: null, avatarUrl: null },
      { did: "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb", handle: null, displayName: null, avatarUrl: null },
    ]);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("/xrpc/app.bsky.actor.searchActorsTypeahead?q=x&limit=5");
  });

  it("asks for profiles in batches of 25", async () => {
    const dids = Array.from(
      { length: 30 },
      (_, i): Did => `did:plc:${String(i).padStart(24, "a")}`,
    );
    const fetchMock = vi.fn(async (url: string) =>
      Response.json({
        profiles: new URL(url).searchParams.getAll("actors").map((did) => ({ did })),
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const profiles = await getBlueskyProfiles(dids);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(profiles.map((p) => p.did)).toEqual(dids);
  });

  it("answers nothing, and logs, when Bluesky fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    expect(await getBlueskyProfile(DID)).toBeNull();
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(String), expect.any(Error));

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("timeout");
      }),
    );
    expect(await getBlueskyProfiles([DID])).toEqual([]);
  });

  it("gives the sitemap verified handles, and throws rather than answer nothing", async () => {
    const other = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb" as const;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          profiles: [
            { did: DID, handle: "someone.example" },
            { did: other, handle: "handle.invalid" },
          ],
        }),
      ),
    );
    expect(await getBlueskyHandles([DID, other, "did:plc:cccccccccccccccccccccccc"])).toEqual(
      new Map([
        [DID, "someone.example"],
        [other, null],
      ]),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    await expect(getBlueskyHandles([DID])).rejects.toThrow("HTTP 503");
  });
});
